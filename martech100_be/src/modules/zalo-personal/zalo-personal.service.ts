import { sharedSenders } from '../zalo-bulk/zalo-senders';
import { channelScope } from '../../common/channel-scope';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ZaloPersonalConnectionStatus } from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnectedSession,
  ZaloPersonalConnectionChallenge,
  ZaloPersonalConnectionState,
  ZaloPersonalConnector,
  ZaloPersonalConversationProfile,
  ZaloPersonalLifecycleHandlers,
  ZaloPersonalStateChange,
  UnconfiguredZaloPersonalConnector,
} from './zalo-personal.connector';
import {
  normalizeZaloBirthDate,
  ZaloBirthDatePrecision,
} from './zalo-birth-date';
import { normalizeVietnameseMobile } from './vietnamese-phone';
import {
  ZaloCustomerIdentityResolver,
  ZaloCustomerIdentity,
  projectIdentity,
  safeZaloImage,
} from './zalo-customer-identity.resolver';
import { isZaloStatusUsable } from './zalo-connection-status';
import { I18nContext } from 'nestjs-i18n';

// Preserve the status vocabulary used by existing Frontend validators.
type PublicStatus = Lowercase<
  Exclude<ZaloPersonalConnectionState, 'AUTH_REQUIRED'>
>;

const PENDING_STATUSES: ZaloPersonalConnectionStatus[] = [
  'CONNECTING',
  'WAITING_FOR_QR_SCAN',
];
const PROFILE_CACHE_TTL_MS = 5 * 60_000;
const PROFILE_REQUEST_TIMEOUT_MS = 8_000;
const ACCOUNT_STATUS_TIMEOUT_MS = 5_000;
const PROFILE_RATE_LIMIT_BACKOFF_MS = [250, 750] as const;
// Terminal expired credentials are never restored automatically.
const LIVE_STATUSES: ZaloPersonalConnectionStatus[] = [
  'CONNECTED',
  'RECONNECTING',
  'ERROR',
];

/** One linked Zalo nick, as the API exposes it. */
export interface ZaloPersonalAccount {
  accountId: string;
  connected: boolean;
  /**
   * True when the nick can be used for work — `connected`, or `reconnecting`
   * and therefore about to be. A client should drive "can I act?" off this,
   * not off `connected`: a reconnecting nick accepts requests (they wait the
   * relogin out) and must not be surfaced as an error. See
   * `zalo-connection-status.ts`.
   */
  usable: boolean;
  status: PublicStatus;
  authRequired?: boolean;
  statusCheckError?: 'TIMEOUT' | 'UNAVAILABLE';
  displayName: string | null;
  avatarUrl: string | null;
  externalUserId: string | null;
  connectedAt: string | null;
  lastSeenAt: string | null;
  /** When a sync last completed for this nick; null means never. */
  lastSyncedAt: string | null;
}

export type ZaloPersonalConnectionResponse =
  | {
      connected: false;
      /** See `ZaloPersonalAccount.usable` — true while `reconnecting`. */
      usable: boolean;
      status: Exclude<PublicStatus, 'connected'>;
      authRequired?: boolean;
    }
  | {
      connected: true;
      usable: true;
      status: 'connected';
      displayName: string | null;
      avatarUrl: string | null;
      externalUserId: string | null;
    };

export interface ZaloPersonalContactResponse {
  userId: string;
  displayName: string | null;
  avatar: string | null;
  phone: string | null;
  friendshipStatus:
    'FRIEND' | 'INCOMING_REQUEST' | 'OUTGOING_REQUEST' | 'NONE' | 'UNKNOWN';
}

export interface ZaloPersonalProfileResponse {
  sourceAccountId?: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  dataStatus?: string;
  avatarFallbackUrl?: string;
  tags?: { id: string; name: string; color: string }[];
  identity?: ZaloCustomerIdentity;
  userId: string;
  displayName: string | null;
  zaloName: string | null;
  avatar: string | null;
  cover: string | null;
  phone: string | null;
  gender: number | null;
  dateOfBirth: string | null;
  dateOfBirthText: string | null;
  dateOfBirthPrecision: ZaloBirthDatePrecision;
  dateOfBirthTimestamp: number | null;
  dateOfBirthTimestampUnit: 'UNIX_SECONDS' | null;
  status: string | null;
  isFriend: boolean | null;
  isBlocked: boolean | null;
  friendshipStatus:
    'FRIEND' | 'INCOMING_REQUEST' | 'OUTGOING_REQUEST' | 'NONE' | 'UNKNOWN';
  source: 'DATABASE' | 'ZALO';
}

const ACCOUNT_SELECT = {
  id: true,
  userId: true,
  status: true,
  connectionId: true,
  challengeExpiresAt: true,
  encryptedCredential: true,
  displayName: true,
  avatarUrl: true,
  externalUserId: true,
  connectedAt: true,
  lastSeenAt: true,
  lastSyncedAt: true,
} satisfies Prisma.ZaloPersonalConnectionSelect;

type AccountRow = Prisma.ZaloPersonalConnectionGetPayload<{
  select: typeof ACCOUNT_SELECT;
}>;

@Injectable()
export class ZaloPersonalService {
  private readonly logger = new Logger(ZaloPersonalService.name);
  private readonly maxAccounts: number;
  private readonly accountStatusRequests = new Map<
    string,
    Promise<AccountRow>
  >();
  private readonly qrRequests = new Map<
    string,
    {
      accountId?: string;
      task: Promise<ZaloPersonalConnectionChallenge & { accountId?: string }>;
    }
  >();
  private readonly profileCache = new Map<
    string,
    { expiresAt: number; value: ZaloPersonalProfileResponse }
  >();
  private readonly profileRequests = new Map<
    string,
    Promise<ZaloPersonalProfileResponse>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: TokenEncryptionService,
    config: ConfigService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly identities: ZaloCustomerIdentityResolver = new ZaloCustomerIdentityResolver(
      prisma,
    ),
  ) {
    this.maxAccounts = config.get<number>('zaloPersonal.maxAccounts')!;
  }

  /**
   * Every nick this user has linked or is in the middle of linking — a nick
   * the user has explicitly disconnected (or an abandoned QR attempt that
   * never became one) no longer belongs on the integration card.
   */
  async listAccounts(
    userId: string,
    options?: { nonBlocking?: boolean; orgId?: string },
  ): Promise<{
    accounts: ZaloPersonalAccount[];
    limit: number;
  }> {
    const shared =
      options?.orgId && !channelScope.getStore()
        ? await sharedSenders(this.prisma, userId, options.orgId)
        : [];
    const owners = new Map(shared.map((a) => [a.id, a]));
    const rows = await this.prisma.zaloPersonalConnection.findMany({
      where: {
        ...(shared.length
          ? {
              OR: [
                { userId },
                ...shared.map((a) => ({ id: a.id, userId: a.userId })),
              ],
            }
          : { userId }),
        status: { not: 'DISCONNECTED' },
      },
      select: ACCOUNT_SELECT,
      orderBy: [{ connectedAt: 'desc' }, { createdAt: 'desc' }],
    });

    // A recovering session must not block or fail the other linked nicks.
    const accounts = await Promise.all(
      rows.map(async (row) => {
        const account = await this.listAccountStatus(
          row.userId,
          row,
          options?.nonBlocking ? 2_000 : ACCOUNT_STATUS_TIMEOUT_MS,
        );
        const owner = owners.get(row.id);
        return owner
          ? { ...account, ownerId: owner.userId, ownerName: owner.ownerName }
          : account;
      }),
    );
    return { accounts, limit: this.maxAccounts };
  }

  private async listAccountStatus(
    userId: string,
    row: AccountRow,
    timeoutMs: number,
  ): Promise<ZaloPersonalAccount> {
    const key = `${userId}:${row.id}`;
    let request = this.accountStatusRequests.get(key);
    if (!request) {
      request = this.reconcile(userId, row);
      this.accountStatusRequests.set(key, request);
      const clear = () => {
        if (this.accountStatusRequests.get(key) === request)
          this.accountStatusRequests.delete(key);
      };
      void request.then(clear, clear);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = Symbol('status-timeout');
    try {
      const current = await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeout), timeoutMs);
        }),
      ]);
      return this.toAccount(current);
    } catch (error) {
      const code = error === timeout ? 'TIMEOUT' : 'UNAVAILABLE';
      this.logger.warn(`Zalo account status check ${code}: ${row.id}`);
      // This is a failed status check, not evidence of a dead session. Do not
      // persist a disconnect, discard credentials or advertise readiness.
      return {
        ...this.toAccount({
          ...row,
          status: LIVE_STATUSES.includes(row.status)
            ? 'RECONNECTING'
            : row.status,
        }),
        connected: false,
        usable: false,
        statusCheckError: code,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async getAccount(
    userId: string,
    accountId: string,
  ): Promise<ZaloPersonalAccount> {
    const row = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: ACCOUNT_SELECT,
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    return this.toAccount(await this.reconcile(userId, row));
  }

  /** Looks up a Zalo user through the selected nick's live zca-js session. */
  async searchContactByPhone(
    userId: string,
    accountId: string,
    rawPhone: string,
  ): Promise<ZaloPersonalContactResponse> {
    const phone = normalizeVietnameseMobile(rawPhone);
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    const contact = await this.connector.findContactByPhone(
      account.connectionId,
      phone.local,
    );
    if (!contact) {
      throw new NotFoundException({
        message: I18nContext.current()!.t('zalo.zaloUserNotFoundByPhoneObj'),
        error: 'ZALO_USER_NOT_FOUND',
      });
    }
    return {
      userId: contact.userId,
      displayName: contact.displayName,
      avatar: contact.avatarUrl,
      phone: phone.e164,
      friendshipStatus: contact.friendshipStatus,
    };
  }

  /** Uses the synced friend row first; Zalo is only queried for uncached contacts. */
  async getContactProfile(
    userId: string,
    accountId: string,
    contactUserId: string,
  ): Promise<ZaloPersonalProfileResponse> {
    this.assertZaloUserId(contactUserId);
    const identity = await this.identities.byContact(
      userId,
      accountId,
      contactUserId,
    );
    if (identity)
      return {
        ...identity.profile,
        userId: contactUserId,
        sourceAccountId: accountId,
        dataStatus: identity.dataStatus,
        tags: identity.tags,
        identity,
      };

    const key = `${userId}:${accountId}:${contactUserId}`;
    const owner = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, status: true },
    });
    if (!owner)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.accountNotFound'),
      );
    const cached = this.profileCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    // Only a nick that is really down serves a stale cache; a reconnecting
    // one goes on to fetch live, waiting the relogin out.
    if (cached && !isZaloStatusUsable(owner.status))
      return { ...cached.value, dataStatus: 'STALE_CACHE' };
    if (cached) this.profileCache.delete(key);

    let request = this.profileRequests.get(key);
    if (request) return this.withProfileTimeout(request);

    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    request = this.profileRequests.get(key);
    if (request) return this.withProfileTimeout(request);
    if (!request) {
      request = this.fetchLiveProfile(account.connectionId, contactUserId).then(
        (value) => {
          value = {
            ...value,
            sourceAccountId: accountId,
            dataStatus: 'ZALO_CACHE',
            avatar: safeZaloImage(value.avatar),
            avatarUrl: safeZaloImage(value.avatar),
            cover: safeZaloImage(value.cover),
            coverUrl: safeZaloImage(value.cover),
            avatarFallbackUrl: projectIdentity(accountId, contactUserId)
              .avatarFallbackUrl,
            tags: [],
          };
          this.profileCache.set(key, {
            expiresAt: Date.now() + PROFILE_CACHE_TTL_MS,
            value,
          });
          return value;
        },
      );
      this.profileRequests.set(key, request);
      void request.then(
        () => this.clearProfileRequest(key, request!),
        () => this.clearProfileRequest(key, request!),
      );
    }
    return this.withProfileTimeout(request);
  }

  private async fetchLiveProfile(
    connectionId: string,
    contactUserId: string,
  ): Promise<ZaloPersonalProfileResponse> {
    let profile: ZaloPersonalConversationProfile | null;
    for (let attempt = 0; ; attempt++) {
      try {
        profile = await this.connector.fetchConversationProfile({
          connectionId,
          threadId: contactUserId,
          threadType: 'USER',
        });
        break;
      } catch (error) {
        if (
          this.isRateLimited(error) &&
          attempt < PROFILE_RATE_LIMIT_BACKOFF_MS.length
        ) {
          await this.delay(PROFILE_RATE_LIMIT_BACKOFF_MS[attempt]);
          continue;
        }
        if (this.isRateLimited(error)) {
          throw new HttpException(
            {
              message: I18nContext.current()!.t('zalo.profileRateLimited'),
              error: 'ZALO_PROFILE_RATE_LIMITED',
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        throw new BadGatewayException({
          message: 'Không thể cập nhật hồ sơ từ Zalo lúc này.',
          error: 'ZALO_PROFILE_UPSTREAM_ERROR',
        });
      }
    }
    if (!profile) {
      throw new NotFoundException({
        message: I18nContext.current()!.t('zalo.profileUnavailable'),
        error: 'ZALO_PROFILE_UNAVAILABLE',
      });
    }
    return this.liveProfile(profile, contactUserId);
  }

  private liveProfile(
    profile: ZaloPersonalConversationProfile,
    contactUserId: string,
  ): ZaloPersonalProfileResponse {
    const birthDate = normalizeZaloBirthDate(
      profile.dateOfBirth,
      profile.dateOfBirthText,
    );
    return {
      userId: profile.userId ?? contactUserId,
      displayName: profile.displayName,
      zaloName: profile.zaloName,
      avatar: profile.avatarUrl,
      cover: profile.coverUrl,
      phone: this.normalizeReturnedPhone(profile.phoneNumber),
      gender: profile.gender,
      ...birthDate,
      status: profile.status,
      isFriend: profile.isFriend,
      isBlocked: profile.isBlocked,
      friendshipStatus: profile.isFriend
        ? 'FRIEND'
        : profile.friendRequest?.incoming
          ? 'INCOMING_REQUEST'
          : profile.friendRequest?.outgoing
            ? 'OUTGOING_REQUEST'
            : profile.friendRequest
              ? 'NONE'
              : 'UNKNOWN',
      source: 'ZALO',
    };
  }

  /** Explicit action route; search/profile calls never invoke this method. */
  async sendFriendRequest(
    userId: string,
    accountId: string,
    contactUserId: string,
    rawMessage: string,
  ): Promise<{ sent: true; userId: string }> {
    this.assertZaloUserId(contactUserId);
    const message = rawMessage.trim();
    if (!message) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.friendMessageRequired'),
      );
    }
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    if (account.externalUserId === contactUserId) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.cannotSelfFriendRequest'),
      );
    }
    await this.connector.sendFriendRequest(
      account.connectionId,
      contactUserId,
      message,
    );
    return { sent: true, userId: contactUserId };
  }

  async listReceivedFriendRequests(userId: string, accountId: string) {
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    const requests =
      (await this.connector.listReceivedFriendRequests?.(
        account.connectionId,
      )) ?? [];
    return { requests };
  }

  async acceptFriendRequest(
    userId: string,
    accountId: string,
    contactUserId: string,
  ): Promise<{ accepted: true; userId: string }> {
    this.assertZaloUserId(contactUserId);
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    if (!this.connector.acceptFriendRequest) {
      throw new BadGatewayException(
        'Zalo Personal connector does not support accepting friend requests.',
      );
    }
    await this.connector.acceptFriendRequest(
      account.connectionId,
      contactUserId,
    );
    return { accepted: true, userId: contactUserId };
  }

  async rejectFriendRequest(
    userId: string,
    accountId: string,
    contactUserId: string,
  ): Promise<{ rejected: true; userId: string }> {
    this.assertZaloUserId(contactUserId);
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    if (!this.connector.rejectFriendRequest) {
      throw new BadGatewayException(
        'Zalo Personal connector does not support rejecting friend requests.',
      );
    }
    await this.connector.rejectFriendRequest(
      account.connectionId,
      contactUserId,
    );
    return { rejected: true, userId: contactUserId };
  }

  async removeFriend(
    userId: string,
    accountId: string,
    contactUserId: string,
  ): Promise<{ removed: true; userId: string }> {
    this.assertZaloUserId(contactUserId);
    const account = await this.requireOwnedConnectedAccount(userId, accountId);
    if (!this.connector.removeFriend) {
      throw new BadGatewayException(
        'Zalo Personal connector does not support removing friends.',
      );
    }
    await this.connector.removeFriend(account.connectionId, contactUserId);
    await this.prisma.zaloFriend.deleteMany({
      where: { accountId, zaloUserId: contactUserId },
    });
    return { removed: true, userId: contactUserId };
  }

  /**
   * Forces an immediate reconnect attempt for one nick instead of waiting
   * for the next `restoreActiveSessions` cron tick (every few minutes) —
   * the "Kết nối lại" action a user reaches for right after seeing a nick
   * drop. Tears down whatever runtime is lingering first so the retry is
   * never short-circuited by `getConnectionStatus` returning a stale status
   * for a connectionId that is still sitting in the in-memory map.
   *
   * Zalo's own session has no refresh-token concept to call — the only way
   * to "refresh" it is logging back in with the stored cookie, same as the
   * automatic restore does. If that cookie is genuinely dead, this fails the
   * same way the cron would and the nick needs a fresh QR scan; there is no
   * token exchange to fall back to.
   *
   * EXPIRED is terminal authentication failure, not a network retry state.
   * It requires a fresh QR; polling and manual retries never reuse that cookie.
   */
  async reconnectAccount(
    userId: string,
    accountId: string,
  ): Promise<ZaloPersonalAccount> {
    const row = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: ACCOUNT_SELECT,
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    if (
      row.status === 'EXPIRED' ||
      (row.status === 'ERROR' && row.externalUserId && !row.encryptedCredential)
    ) {
      return this.toAccount(await this.reconcile(userId, row));
    }
    if (!row.connectionId || !row.encryptedCredential) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.nickNeverConnectedRescan'),
      );
    }

    // The connector coalesces restores and owns the retry budget. Disconnecting
    // here used to reset that budget, allowing rejected cookies to be retried.
    await this.refreshRuntime(userId, row);
    const refreshed = await this.prisma.zaloPersonalConnection.findUnique({
      where: { id: row.id },
      select: ACCOUNT_SELECT,
    });
    return this.toAccount(refreshed ?? row);
  }

  /**
   * Re-pulls name/avatar for an already-CONNECTED nick straight from Zalo.
   * `reconnectAccount` can't do this — it's a no-op once already connected
   * (see above) — so this exists for the common case of the profile having
   * simply changed since login, not the session having dropped.
   */
  async refreshAccountProfile(
    userId: string,
    accountId: string,
  ): Promise<ZaloPersonalAccount> {
    const row = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: ACCOUNT_SELECT,
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    if (!isZaloStatusUsable(row.status) || !row.connectionId) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.nickNotConnectedCannotReload'),
      );
    }

    const profile = await this.connector.fetchOwnProfile(row.connectionId);
    if (!profile) {
      throw new ServiceUnavailableException(
        'Không tải được thông tin nick Zalo. Vui lòng thử lại.',
      );
    }

    const updated = await this.prisma.zaloPersonalConnection.update({
      where: { id: row.id },
      data: {
        displayName: profile.displayName ?? row.displayName,
        avatarUrl: profile.avatarUrl ?? row.avatarUrl,
      },
      select: ACCOUNT_SELECT,
    });
    return this.toAccount(updated);
  }

  /**
   * Summary of the single most relevant nick. Kept alongside `listAccounts`
   * for the connect card, which shows one account at a time: a live nick
   * wins, otherwise whatever QR challenge is in flight.
   */
  async getConnectionStatus(
    userId: string,
  ): Promise<ZaloPersonalConnectionResponse> {
    const { accounts } = await this.listAccounts(userId);
    const account =
      accounts.find((candidate) => candidate.connected) ??
      accounts.find((candidate) =>
        ['reconnecting', 'connecting', 'waiting_for_qr_scan'].includes(
          candidate.status,
        ),
      ) ??
      accounts[0];

    if (!account)
      return { connected: false, usable: false, status: 'disconnected' };
    if (!account.connected) {
      return {
        connected: false,
        usable: account.usable,
        status: account.status as Exclude<PublicStatus, 'connected'>,
        ...(account.authRequired ? { authRequired: true } : {}),
      };
    }
    return {
      connected: true,
      usable: true,
      status: 'connected',
      displayName: account.displayName,
      avatarUrl: account.avatarUrl,
      externalUserId: account.externalUserId,
    };
  }

  /**
   * Starts a QR challenge. Reauthentication keeps the original account id;
   * additional nicks get a separate row and never overwrite a linked identity.
   */
  async connect(
    userId: string,
    accountId?: string,
  ): Promise<ZaloPersonalConnectionChallenge & { accountId?: string }> {
    const pending = this.qrRequests.get(userId);
    if (pending) {
      if (accountId && pending.accountId !== accountId)
        throw new ConflictException(
          'Một yêu cầu kết nối Zalo khác đang được xử lý.',
        );
      return pending.task;
    }
    const request = {
      accountId,
      task: this.beginConnection(userId, accountId),
    };
    this.qrRequests.set(userId, request);
    try {
      return await request.task;
    } finally {
      if (this.qrRequests.get(userId) === request)
        this.qrRequests.delete(userId);
    }
  }

  private async beginConnection(
    userId: string,
    accountId?: string,
  ): Promise<ZaloPersonalConnectionChallenge & { accountId?: string }> {
    if (this.connector instanceof UnconfiguredZaloPersonalConnector) {
      return this.connector.startConnection({ userId });
    }

    const { accounts } = await this.listAccounts(userId);
    const recoveryAccount = accountId
      ? accounts.find((account) => account.accountId === accountId)
      : accounts.find((account) => account.authRequired);
    if (accountId && !recoveryAccount)
      throw new NotFoundException('Không tìm thấy nick Zalo cần xác thực lại.');
    if (
      recoveryAccount &&
      ['connected', 'reconnecting'].includes(recoveryAccount.status)
    )
      throw new ConflictException(
        'Nick Zalo đang kết nối; không tạo thêm phiên QR.',
      );
    if (
      accounts.some((account) =>
        ['connecting', 'waiting_for_qr_scan'].includes(account.status),
      )
    ) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.connectionAlreadyInProgress'),
      );
    }
    const liveCount = accounts.filter((account) =>
      ['connected', 'reconnecting'].includes(account.status),
    ).length;
    if (liveCount >= this.maxAccounts) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.maxAccountsPerUser', {
          args: { maxAccounts: this.maxAccounts },
        }),
      );
    }

    // Abandoned attempts never became a nick, so they are safe to clear and
    // would otherwise pile up one row per failed scan.
    await this.prisma.zaloPersonalConnection.deleteMany({
      where: {
        userId,
        externalUserId: null,
        status: { in: ['EXPIRED', 'ERROR', 'DISCONNECTED'] },
      },
    });

    const account = recoveryAccount
      ? { id: recoveryAccount.accountId }
      : await this.prisma.zaloPersonalConnection.create({
          data: { userId, status: 'DISCONNECTED' },
          select: { id: true },
        });

    try {
      if (recoveryAccount) {
        const existing = await this.prisma.zaloPersonalConnection.findFirst({
          where: { id: account.id, userId },
          select: { connectionId: true },
        });
        await this.connector.disconnect({
          userId,
          connectionId: existing?.connectionId,
        });
      }
      const challenge = await this.connector.startConnection({
        userId,
        lifecycle: this.createLifecycle(userId, account.id),
      });
      return { ...challenge, accountId: account.id };
    } catch (error) {
      if (!recoveryAccount)
        await this.prisma.zaloPersonalConnection.deleteMany({
          where: { id: account.id, externalUserId: null },
        });
      throw error;
    }
  }

  /**
   * Disconnects one nick WITHOUT deleting its row — `ZaloConversation` and
   * `ZaloMessage` cascade off `ZaloPersonalConnection.id` (see schema), so a
   * hard delete here used to wipe every message the nick ever synced. This
   * only clears the live session fields; the inbox history stays, read-only,
   * under the same account id. Reconnecting the same nick later reattaches
   * to it (see `persistConnected`) rather than starting a second, empty one.
   */
  async disconnectAccount(
    userId: string,
    accountId: string,
  ): Promise<{ connected: false; status: 'disconnected' }> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, connectionId: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );

    try {
      await this.connector.disconnect({
        userId,
        connectionId: account.connectionId,
      });
    } finally {
      await this.prisma.zaloPersonalConnection.updateMany({
        where: { id: account.id },
        data: {
          status: 'DISCONNECTED',
          connectionId: null,
          encryptedCredential: null,
          challengeExpiresAt: null,
        },
      });
    }
    return { connected: false, status: 'disconnected' };
  }

  /** Unlinks every nick — what the connect card's single "disconnect" does. */
  async disconnect(userId: string): Promise<{
    connected: false;
    status: 'disconnected';
  }> {
    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      where: { userId },
      select: { connectionId: true },
    });

    try {
      for (const account of accounts) {
        await this.connector.disconnect({
          userId,
          connectionId: account.connectionId,
        });
      }
    } finally {
      // See disconnectAccount: keeps every nick's conversation/message
      // history instead of cascading it away.
      await this.prisma.zaloPersonalConnection.updateMany({
        where: { userId },
        data: {
          status: 'DISCONNECTED',
          connectionId: null,
          encryptedCredential: null,
          challengeExpiresAt: null,
        },
      });
    }

    return { connected: false, status: 'disconnected' };
  }

  /**
   * Re-opens a live session for every nick that was connected when the
   * process last ran. Without this, a nick only reconnects when somebody
   * happens to poll its status — and an inbox that depends on the listener
   * would silently receive nothing after a restart.
   */
  async restoreActiveSessions(): Promise<{
    restored: number;
    failed: number;
  }> {
    const rows = await this.prisma.zaloPersonalConnection.findMany({
      where: {
        status: { in: LIVE_STATUSES },
        connectionId: { not: null },
        encryptedCredential: { not: null },
      },
      select: ACCOUNT_SELECT,
    });

    let restored = 0;
    let failed = 0;
    // Sequential on purpose: each restore is a full Zalo login, and firing
    // them all at once is what gets an IP rate-limited.
    for (const row of rows) {
      try {
        const status = await this.refreshRuntime(row.userId, row);
        if (status === 'CONNECTED') restored += 1;
        else failed += 1;
      } catch {
        failed += 1;
        this.logger.warn(`Zalo Personal restore failed for account ${row.id}`);
      }
    }
    return { restored, failed };
  }

  /**
   * Expires a stale QR challenge and re-attaches a live runtime, returning
   * the row as it now stands.
   */
  private async reconcile(
    userId: string,
    row: AccountRow,
  ): Promise<AccountRow> {
    // Includes terminal rows created by older versions, before invalid
    // credentials were cleared at the lifecycle boundary.
    if (row.status === 'EXPIRED' && row.encryptedCredential) {
      await this.prisma.zaloPersonalConnection.updateMany({
        where: {
          id: row.id,
          userId,
          connectionId: row.connectionId,
          status: 'EXPIRED',
        },
        data: { encryptedCredential: null },
      });
      return { ...row, encryptedCredential: null };
    }
    if (
      PENDING_STATUSES.includes(row.status) &&
      row.challengeExpiresAt &&
      row.challengeExpiresAt <= new Date()
    ) {
      await this.connector.disconnect({
        userId,
        connectionId: row.connectionId,
      });
      await this.prisma.zaloPersonalConnection.updateMany({
        where: { id: row.id, status: { in: PENDING_STATUSES } },
        data: { status: 'EXPIRED', challengeExpiresAt: null },
      });
      return { ...row, status: 'EXPIRED', challengeExpiresAt: null };
    }

    if (
      !LIVE_STATUSES.includes(row.status) ||
      !row.connectionId ||
      !row.encryptedCredential
    ) {
      return row;
    }

    const runtimeState = await this.refreshRuntime(userId, row);
    const refreshed = await this.prisma.zaloPersonalConnection.findUnique({
      where: { id: row.id },
      select: ACCOUNT_SELECT,
    });
    const current = refreshed ?? row;
    return runtimeState && runtimeState !== current.status
      ? { ...current, status: runtimeState }
      : current;
  }

  /**
   * Asks the connector for this account's live state, which also restores
   * the session from stored credentials when the process no longer holds it.
   */
  private async refreshRuntime(
    userId: string,
    row: AccountRow,
  ): Promise<ZaloPersonalConnectionStatus | null> {
    if (!row.connectionId || !row.encryptedCredential) return null;
    const runtime = await this.connector.getConnectionStatus({
      userId,
      connectionId: row.connectionId,
      credential: this.decryptCredential(row.encryptedCredential),
      lifecycle: this.createLifecycle(userId, row.id),
    });
    return runtime
      ? runtime.state === 'AUTH_REQUIRED'
        ? 'EXPIRED'
        : (runtime.state as ZaloPersonalConnectionStatus)
      : null;
  }

  private async requireOwnedConnectedAccount(
    userId: string,
    accountId: string,
  ): Promise<{ connectionId: string; externalUserId: string | null }> {
    if (this.connector instanceof UnconfiguredZaloPersonalConnector) {
      throw new NotImplementedException(
        'Zalo Personal connector is not configured',
      );
    }
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: {
        connectionId: true,
        externalUserId: true,
        status: true,
      },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    if (!isZaloStatusUsable(account.status) || !account.connectionId) {
      throw new ServiceUnavailableException({
        message: 'Nick Zalo chưa kết nối.',
        error: 'ZALO_ACCOUNT_OFFLINE',
      });
    }
    return {
      connectionId: account.connectionId,
      externalUserId: account.externalUserId,
    };
  }

  private assertZaloUserId(userId: string): void {
    if (!/^\d{5,30}$/.test(userId)) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidUserId'),
      );
    }
  }

  private withProfileTimeout<T>(request: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new GatewayTimeoutException({
              message: 'Zalo phản hồi hồ sơ quá chậm. Vui lòng thử lại sau.',
              error: 'ZALO_PROFILE_TIMEOUT',
            }),
          ),
        PROFILE_REQUEST_TIMEOUT_MS,
      );
      void request.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  private clearProfileRequest(
    key: string,
    request: Promise<ZaloPersonalProfileResponse>,
  ): void {
    if (this.profileRequests.get(key) === request) {
      this.profileRequests.delete(key);
    }
  }

  private isRateLimited(error: unknown): boolean {
    const candidate = error as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      message?: unknown;
    };
    return (
      candidate?.status === 429 ||
      candidate?.statusCode === 429 ||
      candidate?.code === 429 ||
      (typeof candidate?.message === 'string' &&
        /(?:status(?: code)?\s*)?429|too many requests/i.test(
          candidate.message,
        ))
    );
  }

  private delay(milliseconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }

  private normalizeReturnedPhone(phone: string | null): string | null {
    if (!phone) return null;
    try {
      return normalizeVietnameseMobile(phone).e164;
    } catch {
      return null;
    }
  }

  private toAccount(row: AccountRow): ZaloPersonalAccount {
    return {
      accountId: row.id,
      connected: row.status === 'CONNECTED',
      usable: isZaloStatusUsable(row.status),
      status: row.status.toLowerCase() as PublicStatus,
      ...((row.status === 'EXPIRED' &&
        (row.externalUserId || row.encryptedCredential)) ||
      (row.status === 'ERROR' && row.externalUserId && !row.encryptedCredential)
        ? { authRequired: true }
        : {}),
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      externalUserId: row.externalUserId,
      connectedAt: row.connectedAt?.toISOString() ?? null,
      lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
      lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    };
  }

  private createLifecycle(
    userId: string,
    accountId: string,
  ): ZaloPersonalLifecycleHandlers {
    return {
      onStateChange: (change) => this.persistState(accountId, change),
      onConnected: (session) => this.persistConnected(accountId, session),
      onConnectionClosed: (connectionId) =>
        this.handleConnectionClosed(userId, accountId, connectionId),
      onError: (connectionId) =>
        this.handleConnectionClosed(userId, accountId, connectionId),
    };
  }

  /** Closed/error events enter the same recovery gate as boot and polling. */
  private async handleConnectionClosed(
    userId: string,
    accountId: string,
    connectionId: string,
  ): Promise<void> {
    const row = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, connectionId },
      select: ACCOUNT_SELECT,
    });
    // Nothing to resume with (manually disconnected since, or a stale event
    // for an attempt that has already moved on to a different connectionId).
    if (!row?.connectionId || !row.encryptedCredential) return;

    try {
      await this.refreshRuntime(userId, row);
    } catch {
      this.logger.warn(
        `Immediate Zalo reconnect failed for account ${accountId}`,
      );
    }
  }

  private async persistState(
    accountId: string,
    change: ZaloPersonalStateChange,
  ): Promise<void> {
    if (change.state === 'CONNECTING') {
      // Claims the row for this runtime session. The reset is a no-op while
      // the same attempt is still running (nothing is written until
      // `onConnected`) and clears what a previous failed attempt left behind.
      await this.prisma.zaloPersonalConnection.updateMany({
        where: { id: accountId },
        data: {
          connectionId: change.connectionId,
          status: 'CONNECTING',
          challengeExpiresAt: change.challengeExpiresAt,
          connectionMethod: null,
          encryptedCredential: null,
        },
      });
      return;
    }

    await this.prisma.zaloPersonalConnection.updateMany({
      where: { id: accountId, connectionId: change.connectionId },
      data: {
        // Keep the existing database enum and discard only a rejected credential.
        status:
          change.state === 'AUTH_REQUIRED'
            ? 'EXPIRED'
            : (change.state as ZaloPersonalConnectionStatus),
        challengeExpiresAt: change.challengeExpiresAt,
        ...(change.state === 'AUTH_REQUIRED'
          ? { encryptedCredential: null }
          : {}),
      },
    });
  }

  private async persistConnected(
    accountId: string,
    session: ZaloPersonalConnectedSession,
  ): Promise<void> {
    const target = await this.prisma.zaloPersonalConnection.findUnique({
      where: { id: accountId },
      select: { externalUserId: true },
    });
    if (
      target?.externalUserId &&
      target.externalUserId !== session.externalUserId
    )
      throw new ConflictException(
        'Hãy quét QR bằng đúng nick Zalo đang xác thực lại.',
      );
    const encryptedCredential = this.encryption.encrypt(session.credential);

    // Reconnecting a nick that was disconnected earlier (see
    // disconnectAccount/disconnect) lands here as a brand new row — `connect`
    // always creates one — while the old row, kept specifically to preserve
    // its history, still holds that nick's externalUserId. Reparent its
    // conversations onto THIS row and drop the now-empty old one, so
    // the unique externalUserId constraint doesn't block the reconnect and
    // the account's history keeps accumulating under one id instead of
    // forking into a disconnected husk plus a fresh empty one.
    const previous = await this.prisma.zaloPersonalConnection.findUnique({
      where: { externalUserId: session.externalUserId },
      select: { id: true, userId: true },
    });
    if (previous && previous.id !== accountId) {
      const target = await this.prisma.zaloPersonalConnection.findUnique({
        where: { id: accountId },
        select: { userId: true },
      });
      if (!target || previous.userId !== target.userId) {
        throw new ConflictException(
          I18nContext.current()!.t('zalo.accountBelongsToAnotherUser'),
        );
      }
      await this.prisma.$transaction([
        this.prisma.zaloFriend.updateMany({
          where: { accountId: previous.id },
          data: { accountId },
        }),
        this.prisma.zaloFriendSync.updateMany({
          where: { accountId: previous.id },
          data: { accountId },
        }),
        this.prisma.zaloConversation.updateMany({
          where: { accountId: previous.id },
          data: { accountId },
        }),
        // Tags live at the user level now (not per nick), so there is
        // nothing to reparent for them here.
        this.prisma.zaloPersonalConnection.delete({
          where: { id: previous.id },
        }),
      ]);
    }

    let result: { count: number };
    try {
      result = await this.prisma.zaloPersonalConnection.updateMany({
        where: { id: accountId, connectionId: session.connectionId },
        data: {
          externalUserId: session.externalUserId,
          displayName: session.displayName,
          avatarUrl: session.avatarUrl,
          status: 'CONNECTED',
          connectionMethod: session.connectionMethod,
          encryptedCredential,
          connectedAt: session.connectedAt,
          lastSeenAt: session.lastSeenAt,
          challengeExpiresAt: null,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          I18nContext.current()!.t('zalo.nickAlreadyConnected'),
        );
      }
      throw error;
    }
    if (result.count !== 1) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.connectionStale'),
      );
    }
  }

  private decryptCredential(encryptedCredential: string): string {
    try {
      return this.encryption.decrypt(encryptedCredential);
    } catch {
      throw new ServiceUnavailableException(
        'Stored Zalo Personal credential cannot be decrypted',
      );
    }
  }
}
