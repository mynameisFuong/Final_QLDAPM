import { randomUUID } from 'node:crypto';
import {
  assertLocalDemoDatabase,
  localDemoDatabaseEnabled,
} from '../../common/local-demo-database';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { ZaloApiError } from 'zca-js';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
  UnconfiguredZaloPersonalConnector,
} from '../zalo-personal/zalo-personal.connector';
import {
  isZaloStatusReconnecting,
  isZaloStatusUsable,
} from '../zalo-personal/zalo-connection-status';
import { ZaloInboxSyncService } from '../zalo-inbox/zalo-inbox-sync.service';
import {
  confirmedZaloMessageId,
  ZaloConfirmedSendPersistenceError,
} from '../zalo-personal/zalo-send-confirmation';
import { ZaloPersonalOutgoingAttachment } from '../zalo-personal/zalo-personal.connector';
import { ZaloBulkAssetStore } from './zalo-bulk-assets';
import {
  BulkOutcome,
  BulkProviderError,
  BULK_IMAGE_TIMEOUT_MS,
  BULK_LOOKUP_HOURLY_COOLDOWN_MS,
  BULK_LOOKUP_TIMEOUT_MS,
  BULK_PROVIDER_TIMEOUT_MS,
  BULK_READY_TIMEOUT_MS,
} from './zalo-bulk.types';

const RATE_LIMITED_PATTERN = /rate.?limit|too many|quá nhiều|hạn mức/;
const PROTECTED_PATTERN =
  /captcha|checkpoint|spam|tạm khóa|tạm khoá|temporarily blocked/;
const STRANGER_MESSAGE_BLOCKED_PATTERN =
  /(bị chặn|bị cấm) nhắn tin (với|cho) người lạ/;
const LOOKUP_HOURLY_LIMIT_PATTERN =
  /tìm số điện thoại quá nhiều lần trong 1 giờ/;
const LOOKUP_DAILY_LIMIT_PATTERN =
  /tìm số điện thoại quá nhiều lần trong 1 ngày/;
const CANNOT_MESSAGE_PATTERN =
  /không thể nhận tin nhắn từ bạn|không nhận tin nhắn từ người lạ|không muốn nhận tin nhắn|cannot receive messages from you|privacy settings/;
const SEARCH_RESTRICTED_PATTERN =
  /(không|chưa) cho phép (người lạ |ai )?tìm kiếm|tìm kiếm.{0,30}(riêng tư|bị chặn|bị hạn chế)|search.{0,30}(privacy|not allowed|disabled)/;
const TRANSPORT_PATTERN =
  /fetch failed|socket hang up|network|enotfound|econnreset|econnrefused|etimedout|eai_again/;
const TRANSPORT_CODES = [
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ENOTFOUND',
];
/**
 * Codes that mean the nick genuinely cannot send. `ZALO_RECONNECTING` is
 * deliberately absent: a relogin in flight is waited out, not failed — see
 * `zalo-connection-status.ts`.
 */
const OFFLINE_CODES = [
  'ZALO_SESSION_OFFLINE',
  'ZALO_EXPIRED',
  'ZALO_ACCOUNT_UNAVAILABLE',
];
const STRANGER_MESSAGE_BLOCKED_CODES = ['802', '120'];
const LOOKUP_HOURLY_LIMIT_CODES = ['312'];
const LOOKUP_DAILY_LIMIT_CODES = ['313'];
const SEARCH_RESTRICTED_CODES = ['212'];
const NOT_FOUND_CODES = ['216', '219'];
const RECIPIENT_BLOCKED_CODES = ['210'];
const CANNOT_MESSAGE_CODES = ['119', '122', '123', '127'];

const lookupTimeout = () =>
  new BulkProviderError(
    'LOOKUP_TIMEOUT',
    'CONNECTION_ERROR',
    false,
    null,
    true,
  );
const readyTimeout = () =>
  new BulkProviderError(
    'ACCOUNT_STATUS_TIMEOUT',
    'UNKNOWN_ERROR',
    true,
    null,
    true,
    true,
  );
const sendTimeout = () =>
  new BulkProviderError('PROVIDER_TIMEOUT', 'UNKNOWN_ERROR', false);

const preDispatchFailure = (code: string, backoff: boolean) =>
  new BulkProviderError(code, 'UNKNOWN_ERROR', true, null, true, backoff);

function providerCodeOf(record: Record<string, unknown>): string | null {
  const raw =
    typeof record.code === 'number' || typeof record.code === 'string'
      ? String(record.code).slice(0, 32)
      : null;
  return raw && (/^-?\d{1,10}$/.test(raw) || TRANSPORT_CODES.includes(raw))
    ? raw
    : null;
}

function causeCodeOf(record: Record<string, unknown>): string | null {
  const cause = record.cause;
  return cause && typeof cause === 'object'
    ? providerCodeOf(cause as Record<string, unknown>)
    : null;
}

export function failureDetail(error: unknown): string | null {
  if (!(error instanceof ZaloApiError)) return null;
  const text = String(error.message ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\d{7,}/g, '***')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, 255) : null;
}

export function classifyBulkError(
  error: unknown,
  lookup = false,
): BulkProviderError {
  if (error instanceof BulkProviderError) return error;
  const record =
    error && typeof error === 'object'
      ? (error as Record<string, unknown>)
      : {};
  const detail = failureDetail(error);
  const code = providerCodeOf(record);
  const transportCode = code ?? causeCodeOf(record);
  const failure = (
    errorCode: string,
    outcome: BulkOutcome,
    pause: boolean,
    safeToRetry = false,
    backoff = false,
    providerCode: string | null = code,
  ) =>
    new BulkProviderError(
      errorCode,
      outcome,
      pause,
      providerCode,
      safeToRetry,
      backoff,
      detail,
    );
  const response = error instanceof HttpException ? error.getResponse() : null;
  const localCode = String(
    response && typeof response === 'object'
      ? (response as Record<string, unknown>).error
      : '',
  );
  if (localCode === 'ZALO_LOCAL_SEND_RATE_LIMIT')
    return preDispatchFailure('LOCAL_RATE_LIMIT', true);
  if (localCode === 'ZALO_LOCAL_LOOKUP_RATE_LIMIT')
    return preDispatchFailure('LOCAL_LOOKUP_RATE_LIMIT', true);
  if (localCode === 'ZALO_THREAD_TYPE_CONFLICT')
    return new BulkProviderError('THREAD_TYPE_CONFLICT', 'UNVERIFIED', false);
  if (OFFLINE_CODES.includes(localCode))
    return preDispatchFailure('ACCOUNT_OFFLINE', true);
  const status = error instanceof HttpException ? error.getStatus() : null;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (
    (code && LOOKUP_HOURLY_LIMIT_CODES.includes(code)) ||
    LOOKUP_HOURLY_LIMIT_PATTERN.test(message)
  )
    return new BulkProviderError(
      'LOOKUP_HOURLY_LIMIT',
      'UNKNOWN_ERROR',
      false,
      code,
      true,
      true,
      detail,
      BULK_LOOKUP_HOURLY_COOLDOWN_MS,
    );
  if (
    (code && LOOKUP_DAILY_LIMIT_CODES.includes(code)) ||
    LOOKUP_DAILY_LIMIT_PATTERN.test(message)
  )
    return failure('LOOKUP_DAILY_LIMIT', 'UNKNOWN_ERROR', true, true, false);
  if (
    (code && STRANGER_MESSAGE_BLOCKED_CODES.includes(code)) ||
    STRANGER_MESSAGE_BLOCKED_PATTERN.test(message)
  )
    return failure(
      'STRANGER_MESSAGE_BLOCKED',
      'UNKNOWN_ERROR',
      true,
      true,
      false,
    );
  if (status === 429 || RATE_LIMITED_PATTERN.test(message))
    return failure('PROVIDER_RATE_LIMITED', 'UNKNOWN_ERROR', true, true, true);
  if (PROTECTED_PATTERN.test(message))
    return failure('PROVIDER_PROTECTION', 'UNKNOWN_ERROR', true);
  if (status === 401 || status === 403)
    return failure('PROVIDER_AUTH_OR_RESTRICTION', 'UNKNOWN_ERROR', true);
  if (lookup) {
    if (code && NOT_FOUND_CODES.includes(code))
      return failure('ZALO_USER_NOT_FOUND', 'NOT_FOUND', false);
    if (code && RECIPIENT_BLOCKED_CODES.includes(code))
      return failure('RECIPIENT_ACCOUNT_BLOCKED', 'CANNOT_MESSAGE', false);
    if (
      (code && SEARCH_RESTRICTED_CODES.includes(code)) ||
      SEARCH_RESTRICTED_PATTERN.test(message)
    )
      return failure('ZALO_SEARCH_RESTRICTED', 'SEARCH_RESTRICTED', false);
    if (
      (transportCode && TRANSPORT_CODES.includes(transportCode)) ||
      TRANSPORT_PATTERN.test(message)
    )
      return failure(
        'LOOKUP_CONNECTION_ERROR',
        'CONNECTION_ERROR',
        false,
        true,
        false,
        transportCode,
      );
    return failure('PROVIDER_UNKNOWN_ERROR', 'UNVERIFIED', false, true);
  }
  if (code && RECIPIENT_BLOCKED_CODES.includes(code))
    return failure('RECIPIENT_ACCOUNT_BLOCKED', 'CANNOT_MESSAGE', false);
  if (
    (code && CANNOT_MESSAGE_CODES.includes(code)) ||
    CANNOT_MESSAGE_PATTERN.test(message)
  )
    return failure('RECIPIENT_CANNOT_MESSAGE', 'CANNOT_MESSAGE', false);
  return failure('PROVIDER_UNKNOWN_ERROR', 'UNKNOWN_ERROR', false);
}

export async function bulkDeadline<T>(
  promise: Promise<T>,
  milliseconds = BULK_PROVIDER_TIMEOUT_MS,
  onTimeout: () => BulkProviderError = sendTimeout,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(onTimeout()), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

@Injectable()
export class ZaloBulkAdapter {
  private readonly assets: ZaloBulkAssetStore;
  private readonly demoAccounts = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly sync: ZaloInboxSyncService,
  ) {
    this.assets = new ZaloBulkAssetStore(prisma);
  }

  async ready(userId: string, accountId: string): Promise<string> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { connectionId: true, status: true, externalUserId: true },
    });
    if (account?.externalUserId?.startsWith('local-zalo-bulk-demo-v1:')) {
      assertLocalDemoDatabase('ZALO_BULK_LOCAL_DEMO');
      this.demoAccounts.set(accountId, userId);
      return `local-zalo-bulk-demo:${accountId}`;
    }
    if (localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO'))
      throw new BulkProviderError('LOCAL_DEMO_ONLY', 'UNKNOWN_ERROR', true);
    if (this.connector instanceof UnconfiguredZaloPersonalConnector)
      throw new BulkProviderError(
        'CONNECTOR_UNAVAILABLE',
        'UNKNOWN_ERROR',
        true,
        null,
        true,
        true,
      );
    const offline = () =>
      new BulkProviderError(
        'ACCOUNT_OFFLINE',
        'UNKNOWN_ERROR',
        true,
        null,
        true,
        true,
      );
    // A reconnecting nick is not offline; `getConnectionStatus` below drives
    // the recovery and the wait, and only a settled failure counts.
    if (!account?.connectionId || !isZaloStatusUsable(account.status))
      throw offline();
    const runtime = await bulkDeadline(
      this.connector.getConnectionStatus({
        userId,
        connectionId: account.connectionId,
      }),
      BULK_READY_TIMEOUT_MS,
      readyTimeout,
    );
    if (!runtime?.connected || runtime.state !== 'CONNECTED') {
      // Still mid-relogin at this point: retryable and backed off, never a
      // hard send failure for the row.
      if (isZaloStatusReconnecting(runtime?.state)) throw readyTimeout();
      throw offline();
    }
    return account.connectionId;
  }

  async lookup(connectionId: string, phone: string) {
    if (connectionId.startsWith('local-zalo-bulk-demo:')) {
      assertLocalDemoDatabase('ZALO_BULK_LOCAL_DEMO');
      const accountId = connectionId.slice('local-zalo-bulk-demo:'.length);
      if (!this.demoAccounts.has(accountId))
        throw new BulkProviderError('ACCOUNT_OFFLINE', 'UNKNOWN_ERROR', true);
      const friend = await this.prisma.zaloFriend.findFirst({
        where: {
          accountId,
          account: { userId: this.demoAccounts.get(accountId)! },
          profile: { path: '$.phoneNumber', equals: phone },
        },
        select: { zaloUserId: true, name: true },
      });
      return friend
        ? {
            userId: friend.zaloUserId,
            displayName: friend.name ?? '[DEMO] Khách',
          }
        : null;
    }
    if (localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO'))
      throw new BulkProviderError('LOCAL_DEMO_ONLY', 'UNKNOWN_ERROR', true);
    try {
      return await bulkDeadline(
        this.connector.findContactByPhone(
          connectionId,
          phone.replace(/^\+/, ''),
          { rawErrors: true, includeFriendship: false },
        ),
        BULK_LOOKUP_TIMEOUT_MS,
        lookupTimeout,
      );
    } catch (error) {
      throw classifyBulkError(error, true);
    }
  }

  async prepare(
    accountId: string,
    targetUserId: string,
    displayName: string | null,
  ) {
    if (this.demoAccounts.has(accountId)) {
      assertLocalDemoDatabase('ZALO_BULK_LOCAL_DEMO');
      return;
    }
    if (localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO'))
      throw new BulkProviderError('LOCAL_DEMO_ONLY', 'UNKNOWN_ERROR', true);
    await this.sync
      .ensureDirectConversation(accountId, targetUserId, displayName)
      .catch(() => undefined);
  }

  send(
    userId: string,
    accountId: string,
    targetUserId: string,
    content: string,
  ) {
    return this.dispatch(
      userId,
      accountId,
      targetUserId,
      content,
      undefined,
      BULK_PROVIDER_TIMEOUT_MS,
    );
  }

  async sendImage(
    userId: string,
    accountId: string,
    targetUserId: string,
    assetId: string,
  ) {
    let attachment: ZaloPersonalOutgoingAttachment;
    try {
      attachment = await this.assets.load(assetId);
    } catch (error) {
      throw classifyBulkError(error);
    }
    return this.dispatch(
      userId,
      accountId,
      targetUserId,
      '',
      attachment,
      BULK_IMAGE_TIMEOUT_MS,
    );
  }

  private async dispatch(
    userId: string,
    accountId: string,
    targetUserId: string,
    content: string,
    attachment: ZaloPersonalOutgoingAttachment | undefined,
    timeout: number,
  ) {
    if (this.demoAccounts.has(accountId)) {
      assertLocalDemoDatabase('ZALO_BULK_LOCAL_DEMO');
      if (this.demoAccounts.get(accountId) !== userId)
        throw new BulkProviderError('ACCOUNT_OFFLINE', 'UNKNOWN_ERROR', true);
      return {
        messageId: `local-demo-${randomUUID()}`,
        warning: null as string | null,
      };
    }
    if (localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO'))
      throw new BulkProviderError('LOCAL_DEMO_ONLY', 'UNKNOWN_ERROR', true);
    try {
      const result = await bulkDeadline(
        this.sync.sendMessage(
          userId,
          accountId,
          targetUserId,
          content,
          attachment,
          undefined,
          undefined,
          undefined,
          'USER',
        ),
        timeout,
      );
      const messageId = confirmedZaloMessageId(result.messageId);
      if (!messageId)
        throw new BulkProviderError('SEND_UNCONFIRMED', 'UNKNOWN_ERROR', false);
      return { messageId, warning: null as string | null };
    } catch (error) {
      if (error instanceof ZaloConfirmedSendPersistenceError)
        return {
          messageId: error.providerMessageId,
          warning: 'INBOX_PERSISTENCE_FAILED',
        };
      throw classifyBulkError(error);
    }
  }
}
