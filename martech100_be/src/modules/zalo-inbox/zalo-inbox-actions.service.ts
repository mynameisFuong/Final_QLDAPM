import {
  BadRequestException,
  ConflictException,
  Inject,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { createHash } from 'crypto';
import { Prisma, ZaloMessage } from '@prisma/client';
import { Reactions, SendMessageQuote } from 'zca-js';
import { ZaloConfirmedSendPersistenceError } from '../zalo-personal/zalo-send-confirmation';
import { ZaloUpstreamHttpError } from '../zalo-personal/zalo-http-transport';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
} from '../zalo-personal/zalo-personal.connector';
import {
  IncomingZaloFile,
  IncomingZaloUpload,
  prepareZaloUploads,
  validateZaloVoice,
} from './zalo-upload-validation';
import { I18nContext } from 'nestjs-i18n';

/** Never invent defaults for required provider quote fields. */
export function storedQuote(
  message: Pick<
    ZaloMessage,
    'quoteData' | 'undoneAt' | 'zaloMessageId' | 'clientMessageId' | 'senderId'
  >,
): SendMessageQuote {
  const value = message.quoteData;
  if (
    message.undoneAt ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  )
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.messageMissingQuoteMetadata'),
    );
  const keys = [
    'content',
    'msgType',
    'uidFrom',
    'msgId',
    'cliMsgId',
    'ts',
    'ttl',
  ];
  if (
    keys.some(
      (key) =>
        !Object.prototype.hasOwnProperty.call(value, key) ||
        value[key] === null,
    ) ||
    String(value.msgId) !== message.zaloMessageId ||
    String(value.cliMsgId) !== message.clientMessageId ||
    String(value.uidFrom) !== message.senderId ||
    !Number.isFinite(Number(value.ts)) ||
    !Number.isFinite(Number(value.ttl)) ||
    typeof value.msgType !== 'string' ||
    !validPropertyExt(value.propertyExt) ||
    Number(value.ttl) < 0 ||
    Number(value.ts) <= 0 ||
    (typeof value.content !== 'string' &&
      (typeof value.content !== 'object' || Array.isArray(value.content))) ||
    typeof value.ts !== 'string' ||
    typeof value.ttl !== 'number' ||
    ['msgId', 'cliMsgId', 'uidFrom'].some(
      (key) => typeof value[key] !== 'string',
    )
  )
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.invalidQuoteMetadata'),
    );
  return {
    ...value,
    propertyExt: value.propertyExt ?? undefined,
  } as unknown as SendMessageQuote;
}

function validPropertyExt(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    ['color', 'size', 'type', 'subType'].every(
      (key) => typeof record[key] === 'number',
    ) && typeof record.ext === 'string'
  );
}

@Injectable()
export class ZaloInboxActionsService {
  private readonly gates = new Map<string, number[]>();
  private readonly fileBatches = new Set<symbol>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: ZaloInboxSyncService,
    @Optional()
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector?: ZaloPersonalConnector,
  ) {}

  async recall(
    ownerId: string,
    messageId: string,
    requestId: string,
    mode: 'EVERYONE' | 'ONLY_ME',
  ) {
    const target = await this.target(ownerId, messageId, true);
    return this.execute(
      ownerId,
      requestId,
      ['recall', messageId, mode],
      () => {
        this.assertConnected(target);
        if (mode === 'EVERYONE' && !target.isFromSelf)
          throw new BadRequestException(
            I18nContext.current()!.t('zalo.recallForEveryoneOwnOnly'),
          );
        if (!target.clientMessageId || (mode === 'ONLY_ME' && !target.senderId))
          throw new BadRequestException(
            I18nContext.current()!.t('zalo.messageMissingZaloId'),
          );
      },
      async () => {
        if (mode === 'EVERYONE')
          return {
            mode,
            scope: 'ZALO',
            ...(await this.sync.undoMessage(ownerId, messageId)),
          };
        return {
          mode,
          scope: 'ZALO_ONLY_ME',
          ...(await this.sync.deleteMessageForMe(ownerId, messageId)),
        };
      },
    );
  }

  async forward(
    ownerId: string,
    messageId: string,
    destinationConversationId: string,
    requestId: string,
  ) {
    const source = await this.target(ownerId, messageId);
    if (
      !source.body?.trim() ||
      source.attachment ||
      ![null, 'webchat', 'chat.text'].includes(source.messageType)
    )
      throw new UnprocessableEntityException({
        code: 'UNSUPPORTED_MEDIA_FORWARD',
        message: I18nContext.current()!.t('zalo.unsupportedMediaForward'),
      });
    const destination = await this.prisma.zaloConversation.findFirst({
      where: {
        id: destinationConversationId,
        accountId: source.conversation.accountId,
        account: { userId: ownerId },
      },
      select: { id: true, threadId: true, threadType: true },
    });
    if (!destination)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.destConversationNotFound'),
      );
    return this.execute(
      ownerId,
      requestId,
      ['forward', messageId, destinationConversationId],
      () => this.assertConnected(source),
      async () => {
        if (!this.connector)
          throw new ServiceUnavailableException('Kết nối Zalo chưa sẵn sàng.');
        const sent = await this.connector.forwardText({
          connectionId: source.conversation.account.connectionId!,
          threadId: destination.threadId,
          threadType: destination.threadType,
          text: source.body!,
        });
        if (!sent.messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận chuyển tiếp; không tự gửi lại.',
          );
        return {
          forwarded: true,
          mode: 'NATIVE_TEXT',
          messageId: sent.messageId,
          sourceMessageId: messageId,
          destinationConversationId,
          syncStatus: 'LISTENER_PENDING',
        };
      },
    );
  }

  async sendFiles(
    ownerId: string,
    conversationId: string,
    requestId: string,
    files: IncomingZaloUpload[],
  ) {
    if (this.fileBatches.size >= 2)
      throw new ServiceUnavailableException(
        'Hệ thống đang gửi tệp; vui lòng thử lại sau.',
      );
    const token = Symbol();
    this.fileBatches.add(token);
    let started = false;
    try {
      const validated = await prepareZaloUploads(files);
      const destination = await this.prisma.zaloConversation.findFirst({
        where: { id: conversationId, account: { userId: ownerId } },
        select: {
          id: true,
          accountId: true,
          threadId: true,
          account: { select: { status: true, connectionId: true } },
        },
      });
      if (!destination)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.conversationNotFound'),
        );
      const payload = [
        'files',
        conversationId,
        ...validated.map((file) => [
          file.filename,
          file.contentType,
          file.sha256,
        ]),
      ];
      return await this.execute(
        ownerId,
        requestId,
        payload,
        () => {
          // RECONNECTING counts as live: the relogin is waited out at
          // send time, so it must not be reported as offline here.
          if (
            !isZaloStatusUsable(destination.account.status) ||
            !destination.account.connectionId
          )
            throw new ServiceUnavailableException(
              'Tài khoản Zalo đang offline.',
            );
        },
        async (signal) => {
          started = true;
          try {
            const result = {
              conversationId,
              sourceAccountId: destination.accountId,
              files: validated.map((file, index) => ({
                index,
                filename: file.filename,
                contentType: file.contentType,
                size: file.size,
                sha256: file.sha256,
                phase: 'pending',
                retrySafe: false,
                status: 'PENDING',
                messageId: null as string | null,
                errorCode: null as string | null,
              })),
            };
            const where = { ownerId_requestId: { ownerId, requestId } };
            await this.prisma.zaloInboxAction.update({
              where,
              data: { response: result },
            });
            for (let i = 0; i < validated.length; i++) {
              if (signal.aborted)
                throw new ServiceUnavailableException(
                  'Tác vụ gửi tệp chưa được xác nhận.',
                );
              try {
                result.files[i].phase = 'uploading';
                await this.prisma.zaloInboxAction.update({
                  where,
                  data: { response: result },
                });
                const attachment = await validated[i].load();
                if (signal.aborted)
                  throw new ServiceUnavailableException(
                    'Tác vụ đã hết thời gian.',
                  );
                // SDK sendMessage combines provider upload and send. This is a
                // stage boundary, not a byte-progress or delivery acknowledgement.
                result.files[i].phase = 'sending';
                await this.prisma.zaloInboxAction.update({
                  where,
                  data: { response: result },
                });
                if (signal.aborted)
                  throw new ServiceUnavailableException(
                    'Tác vụ đã hết thời gian.',
                  );
                const sent = await this.sync.sendMessage(
                  ownerId,
                  destination.accountId,
                  destination.threadId,
                  '',
                  attachment,
                );
                if (!sent.messageId)
                  throw new ServiceUnavailableException(
                    'Zalo chưa xác nhận tệp.',
                  );
                result.files[i].status = 'SUCCESS';
                result.files[i].phase = 'sent';
                result.files[i].messageId = sent.messageId;
                await this.prisma.zaloInboxAction.update({
                  where,
                  data: { response: result },
                });
              } catch (error) {
                if (error instanceof ZaloConfirmedSendPersistenceError) {
                  result.files[i].status = 'SUCCESS';
                  result.files[i].phase = 'sent';
                  result.files[i].messageId = error.providerMessageId;
                  result.files[i].errorCode = 'LOCAL_PERSISTENCE_FAILED';
                  await this.prisma.zaloInboxAction.update({
                    where,
                    data: { response: result },
                  });
                  continue;
                }
                // A status write can fail after Zalo already confirmed. Keep the
                // evidence; never rewrite a confirmed send as an upstream failure.
                if (result.files[i].messageId) throw error;
                result.files[i].phase = 'failed';
                const code = (error as { code?: unknown } | null)?.code;
                const rejected =
                  (error instanceof ZaloUpstreamHttpError &&
                    error.upstreamStatus >= 400 &&
                    error.upstreamStatus < 500 &&
                    error.upstreamStatus !== 408) ||
                  (error instanceof HttpException &&
                    error.getStatus() === 429) ||
                  (typeof code === 'number' &&
                    Number.isFinite(code) &&
                    code !== 0);
                result.files[i].status = rejected ? 'FAILED' : 'UNCERTAIN';
                result.files[i].errorCode =
                  error instanceof HttpException && error.getStatus() === 429
                    ? 'ZALO_RATE_LIMITED'
                    : result.files[i].status === 'FAILED'
                      ? 'ZALO_REJECTED'
                      : 'CONFIRMATION_UNKNOWN';
                await this.prisma.zaloInboxAction
                  .update({ where, data: { response: result } })
                  .catch(() => undefined);
                throw new ServiceUnavailableException(
                  'Có tệp chưa được Zalo xác nhận; xem trạng thái tác vụ trước khi thử lại.',
                );
              }
            }
            return result;
          } finally {
            this.fileBatches.delete(token);
          }
        },
        Math.min(120_000, validated.length * 45_000),
      );
    } finally {
      // On timeout work may still hold a provider request/buffer. Keep its
      // admission slot until that actual work settles, not just the HTTP race.
      if (!started) this.fileBatches.delete(token);
    }
  }

  async validateFiles(
    ownerId: string,
    conversationId: string,
    files: IncomingZaloUpload[],
  ) {
    await this.destination(ownerId, conversationId);
    const validated = await prepareZaloUploads(files);
    return {
      valid: true,
      conversationId,
      files: validated.map((file, index) => ({
        index,
        filename: file.filename,
        contentType: file.contentType,
        size: file.size,
        sha256: file.sha256,
        phase: 'pending',
      })),
    };
  }

  /** One voice note; PENDING until Zalo returns a message id. */
  async sendVoice(
    ownerId: string,
    conversationId: string,
    requestId: string,
    file: IncomingZaloFile | undefined,
    claimedDurationMs?: number,
  ) {
    const voice = validateZaloVoice(file, claimedDurationMs);
    const destination = await this.destination(ownerId, conversationId);
    return this.execute(
      ownerId,
      requestId,
      ['voice', conversationId, voice.sha256],
      () => this.assertDestinationConnected(destination),
      async () => {
        const sent = await this.sync.sendVoice(
          ownerId,
          conversationId,
          voice.attachment,
          voice.durationMs,
        );
        if (!sent.messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận tin nhắn thoại; không tự gửi lại.',
          );
        return {
          sent: true,
          messageId: sent.messageId,
          conversationId,
          sourceAccountId: destination.accountId,
          voice: {
            url: sent.voiceUrl,
            contentType: voice.attachment.contentType,
            fileSize: voice.attachment.buffer.byteLength,
            durationMs: voice.durationMs,
            durationSource: voice.durationSource,
          },
        };
      },
      60_000,
    );
  }

  /** Idempotent sticker send; the local row arrives with the listener echo. */
  async sendSticker(
    ownerId: string,
    conversationId: string,
    requestId: string,
    sticker: { id: number; cateId: number; type: number },
  ) {
    const destination = await this.destination(ownerId, conversationId);
    return this.execute(
      ownerId,
      requestId,
      ['sticker', conversationId, sticker.id, sticker.cateId, sticker.type],
      () => this.assertDestinationConnected(destination),
      async () => {
        if (!this.connector)
          throw new ServiceUnavailableException('Kết nối Zalo chưa sẵn sàng.');
        const sent = await this.connector.sendSticker({
          connectionId: destination.account.connectionId!,
          threadId: destination.threadId,
          threadType: destination.threadType,
          sticker: {
            id: sticker.id,
            cateId: sticker.cateId,
            type: sticker.type,
          },
        });
        if (!sent.messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận sticker; không tự gửi lại.',
          );
        return {
          sent: true,
          messageId: sent.messageId,
          conversationId,
          sourceAccountId: destination.accountId,
          mode: 'SYNCED_TO_ZALO',
          syncStatus: 'LISTENER_PENDING',
        };
      },
    );
  }

  private async destination(ownerId: string, conversationId: string) {
    const destination = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      select: {
        id: true,
        accountId: true,
        threadId: true,
        threadType: true,
        account: { select: { status: true, connectionId: true } },
      },
    });
    if (!destination)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    return destination;
  }

  private assertDestinationConnected(destination: {
    account: { status: string; connectionId: string | null };
  }) {
    if (
      !isZaloStatusUsable(destination.account.status) ||
      !destination.account.connectionId
    )
      throw new ServiceUnavailableException('Tài khoản Zalo đang offline.');
  }

  async status(ownerId: string, requestId: string) {
    const action = await this.prisma.zaloInboxAction.findUnique({
      where: { ownerId_requestId: { ownerId, requestId } },
      select: { status: true, response: true, updatedAt: true },
    });
    if (!action)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.taskNotFound'),
      );
    return {
      requestId,
      status:
        action.status === 'PENDING' &&
        Date.now() - action.updatedAt.getTime() > 120_000
          ? 'UNCERTAIN'
          : action.status,
      result: action.response,
      updatedAt: action.updatedAt.toISOString(),
    };
  }

  async reply(
    ownerId: string,
    messageId: string,
    requestId: string,
    text: string,
  ) {
    const target = await this.target(ownerId, messageId);
    const quote = storedQuote(target);
    const message = text.trim();
    if (!message || message.length > 4000)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidReplyContent'),
      );
    return this.execute(
      ownerId,
      requestId,
      ['reply', messageId, message],
      () => this.assertConnected(target),
      async () => {
        const result = await this.sync.sendMessage(
          ownerId,
          target.conversation.accountId,
          target.conversation.threadId,
          message,
          undefined,
          quote,
        );
        if (!result.messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận mã tin nhắn; không tự gửi lại.',
          );
        return {
          sent: true,
          messageId: result.messageId,
          conversationId: target.conversationId,
          replyToMessageId: messageId,
        };
      },
    );
  }

  async react(
    ownerId: string,
    messageId: string,
    requestId: string,
    icon: string,
  ) {
    const target = await this.target(ownerId, messageId);
    if (!Object.values(Reactions).includes(icon as Reactions))
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.reactionNotSupported'),
      );
    return this.execute(
      ownerId,
      requestId,
      ['reaction', messageId, icon],
      () => {
        this.assertConnected(target);
        if (!target.clientMessageId)
          throw new BadRequestException(
            I18nContext.current()!.t('zalo.messageMissingZaloIdForReaction'),
          );
        if (!target.conversation.account.externalUserId)
          throw new ServiceUnavailableException(
            'Chưa xác định được tài khoản Zalo.',
          );
      },
      () => this.sync.reactToMessage(ownerId, messageId, icon),
    );
  }

  private async target(
    ownerId: string,
    messageId: string,
    allowInactive = false,
  ) {
    const message = await this.prisma.zaloMessage.findFirst({
      where: { id: messageId, conversation: { account: { userId: ownerId } } },
      include: { conversation: { include: { account: true } } },
    });
    if (!message)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    if (!allowInactive && message.hiddenForSelfAt)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    if (!allowInactive && message.undoneAt)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.messageAlreadyRecalled'),
      );
    return message;
  }

  private assertConnected(
    target: Awaited<ReturnType<ZaloInboxActionsService['target']>>,
  ) {
    const { status, connectionId } = target.conversation.account;
    if (!isZaloStatusUsable(status) || !connectionId)
      throw new ServiceUnavailableException('Tài khoản Zalo đang offline.');
  }

  async execute<T extends Prisma.InputJsonObject>(
    ownerId: string,
    requestId: string,
    payload: unknown[],
    preflight: () => void | Promise<void>,
    work: (signal: AbortSignal) => Promise<T>,
    timeoutMs = 15_000,
  ): Promise<T> {
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    const where = { ownerId_requestId: { ownerId, requestId } };
    const cached = await this.prisma.zaloInboxAction.findUnique({ where });
    if (cached) {
      if (cached.payloadHash !== payloadHash)
        throw new ConflictException(
          I18nContext.current()!.t('zalo.requestIdAlreadyUsed'),
        );
      if (cached.status === 'SUCCESS') return cached.response as T;
      throw new ConflictException(
        I18nContext.current()!.t('zalo.taskPendingDoNotResend'),
      );
    }
    await preflight();
    const now = Date.now();
    const recent = (this.gates.get(ownerId) ?? []).filter(
      (t) => now - t < 60_000,
    );
    if (recent.length >= 10)
      throw new HttpException(
        I18nContext.current()!.t('zalo.tooFastRetryLater'),
        429,
      );
    this.gates.set(ownerId, [...recent, now]);
    if (this.gates.size > 1000)
      this.gates.delete(this.gates.keys().next().value!);
    try {
      await this.prisma.zaloInboxAction.create({
        data: { ownerId, requestId, payloadHash, status: 'PENDING' },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException(
          I18nContext.current()!.t('zalo.taskInProgress'),
        );
      throw new ServiceUnavailableException(
        'Không thể lưu trạng thái tác vụ Zalo.',
      );
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = new AbortController();
    try {
      const response = await Promise.race([
        work(abort.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            abort.abort();
            reject(
              new ServiceUnavailableException(
                'Zalo phản hồi chậm; trạng thái gửi chưa xác nhận.',
              ),
            );
          }, timeoutMs);
        }),
      ]);
      await this.prisma.zaloInboxAction.update({
        where,
        data: { status: 'SUCCESS', response },
      });
      return response;
    } catch (error) {
      const rejection =
        error instanceof HttpException ? error.getResponse() : null;
      const rejectedGroup =
        rejection &&
        typeof rejection === 'object' &&
        'providerRejected' in rejection &&
        rejection.providerRejected === true;
      const previous = rejectedGroup
        ? await this.prisma.zaloInboxAction
            .findUnique({ where })
            .catch(() => null)
        : null;
      await this.prisma.zaloInboxAction
        .update({
          where,
          data: rejectedGroup
            ? {
                status: 'FAILED',
                response: {
                  ...(previous?.response &&
                  typeof previous.response === 'object' &&
                  !Array.isArray(previous.response)
                    ? previous.response
                    : {}),
                  ...(rejection as Prisma.InputJsonObject),
                },
              }
            : { status: 'UNCERTAIN' },
        })
        .catch(() => undefined);
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Không thể xác nhận tác vụ Zalo; không tự gửi lại.',
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
