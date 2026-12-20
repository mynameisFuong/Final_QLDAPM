import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnprocessableEntityException,
  HttpException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { localDemoDatabaseEnabled } from '../../common/local-demo-database';
import { ZaloUpstreamHttpError } from '../zalo-personal/zalo-http-transport';
import {
  confirmedZaloMessageId,
  ZaloConfirmedSendPersistenceError,
} from '../zalo-personal/zalo-send-confirmation';
import { Prisma, ZaloConversationPreference } from '@prisma/client';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
  ZaloPersonalReceiptEvent,
} from '../zalo-personal/zalo-personal.connector';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import { ZaloConversationPreferencesDto } from './dto/zalo-conversation-preferences.dto';
import { I18nContext } from 'nestjs-i18n';

const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Zalo's own error code for a recipient whose privacy settings refuse
 * messages from people they have not added. It is the recipient's settled
 * choice, not a fault on our side and not something retrying can fix, so it
 * gets its own code instead of a generic rejection — see
 * `ZALO_RECIPIENT_CANNOT_MESSAGE` in the inbox controller.
 */
export const ZALO_CANNOT_MESSAGE_PROVIDER_CODE = 123;
export const ZALO_RECIPIENT_CANNOT_MESSAGE = 'ZALO_RECIPIENT_CANNOT_MESSAGE';
export const isMuted = (
  p: Pick<ZaloConversationPreference, 'muted' | 'muteUntil'> | null,
  now = new Date(),
) => Boolean(p?.muted && (!p.muteUntil || p.muteUntil > now));

@Injectable()
export class ZaloInboxStateService implements OnModuleInit, OnModuleDestroy {
  private unsubscribe?: () => void;
  private stopping = false;
  private readonly logger = new Logger(ZaloInboxStateService.name);
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly events: ZaloInboxEventsService,
  ) {}

  async onModuleInit() {
    // Single backend process: never resend work interrupted by a restart.
    await this.prisma.zaloMessageSendAttempt.updateMany({
      where: { status: 'SENDING' },
      data: { status: 'UNCERTAIN', errorCode: 'PROCESS_RESTARTED' },
    });
    this.unsubscribe = this.connector.onReceipt?.((event) => {
      void this.receiptWithRetry(event).catch(() =>
        this.logger.warn(
          'Zalo receipt persistence failed; no receipt inferred.',
        ),
      );
    });
  }
  onModuleDestroy() {
    this.stopping = true;
    this.unsubscribe?.();
  }
  private async receiptWithRetry(event: ZaloPersonalReceiptEvent) {
    for (let attempt = 0; attempt < 3 && !this.stopping; attempt++) {
      try {
        await this.ingestReceipt(event);
        return;
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, attempt === 0 ? 250 : 1000);
          timer.unref?.();
        });
      }
    }
  }

  private async owned(userId: string, conversationId: string) {
    const row = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      include: { account: true },
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    return row;
  }
  private pref(userId: string, conversationId: string) {
    return this.prisma.zaloConversationPreference.findUnique({
      where: { userId_conversationId: { userId, conversationId } },
    });
  }
  private lockConversation(
    tx: Prisma.TransactionClient,
    userId: string,
    conversationId: string,
  ) {
    return tx.$queryRaw(
      Prisma.sql`SELECT c.id FROM zalo_conversations c JOIN zalo_personal_connections a ON a.id=c.zalo_account_id WHERE c.id=${conversationId} AND a.user_id=${userId} FOR UPDATE`,
    );
  }
  /** Serialize live inserts with local reads, including same-millisecond races. */
  async persistLiveMessage(
    userId: string,
    data: Prisma.ZaloMessageUncheckedCreateInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await this.lockConversation(
        tx,
        userId,
        data.conversationId,
      );
      if (!Array.isArray(locked) || !locked.length)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.conversationNotFoundShort'),
        );
      const pref = await tx.zaloConversationPreference.findFirst({
        where: { conversationId: data.conversationId },
        orderBy: { readAt: 'desc' },
      });
      const inboxReceivedAt = new Date(
        Math.max(Date.now(), (pref?.readAt?.getTime() ?? 0) + 1),
      );
      return tx.zaloMessage.create({ data: { ...data, inboxReceivedAt } });
    });
  }
  private unreadWhere(
    conversationId: string,
    pref: ZaloConversationPreference | null,
  ): Prisma.ZaloMessageWhereInput {
    return {
      conversationId,
      isFromSelf: false,
      hiddenForSelfAt: null,
      deletedAt: null,
      undoneAt: null,
      inboxReceivedAt: pref?.readAt ? { gt: pref.readAt } : { not: null },
    };
  }
  async preferences(userId: string, conversationId: string) {
    const row = await this.owned(userId, conversationId);
    const pref = await this.pref(userId, conversationId);
    const liveUnread = await this.prisma.zaloMessage.count({
      where: this.unreadWhere(conversationId, pref),
    });
    return {
      conversationId,
      sourceAccountId: row.accountId,
      mode: 'LOCAL',
      muted: isMuted(pref),
      notificationsEnabled: !isMuted(pref),
      muteUntil: pref?.muteUntil?.toISOString() ?? null,
      pinned: Boolean(pref?.pinnedAt),
      pinnedAt: pref?.pinnedAt?.toISOString() ?? null,
      unread: Boolean(
        pref?.markedUnread || liveUnread || pref?.legacyUnreadCount,
      ),
      markedUnread: pref?.markedUnread ?? false,
      unreadCount: Math.max(
        pref?.markedUnread ? 1 : 0,
        liveUnread + (pref?.legacyUnreadCount ?? 0),
      ),
      markedUnreadAt: row.markedUnreadAt?.toISOString() ?? null,
      readAt: pref?.readAt?.toISOString() ?? null,
      updatedAt: pref?.updatedAt?.toISOString() ?? null,
      unreadScope: 'STORED_LIVE_MESSAGES_PLUS_LEGACY_BASELINE',
    };
  }
  async patch(
    userId: string,
    conversationId: string,
    dto: ZaloConversationPreferencesDto,
  ) {
    const row = await this.owned(userId, conversationId);
    const changed = ['muted', 'pinned', 'unread'].filter(
      (k) => (dto as any)[k] !== undefined,
    );
    if (
      !changed.length ||
      (dto.durationSeconds !== undefined && dto.muted !== true)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidNotificationConfig'),
      );
    if (dto.syncToZalo) {
      if (!this.connector.onReceipt)
        throw new UnprocessableEntityException('UNSUPPORTED_NATIVE_SETTINGS');
      if (changed.length !== 1 || dto.unread !== undefined)
        throw new BadRequestException(
          I18nContext.current()!.t('zalo.nativeOnlyOnePinOrMute'),
        );
      // Reconnecting is not offline — the native call waits the relogin out.
      if (!isZaloStatusUsable(row.account.status) || !row.account.connectionId)
        throw new ServiceUnavailableException('ZALO_ACCOUNT_OFFLINE');
      const context = {
        connectionId: row.account.connectionId,
        threadId: row.threadId,
        threadType: row.threadType,
      };
      if (dto.muted !== undefined)
        await this.connector.setMutedConversation(
          context,
          dto.muted,
          dto.durationSeconds,
        );
      if (dto.pinned !== undefined)
        await this.connector.setPinnedConversation(context, dto.pinned);
    }
    const data: Prisma.ZaloConversationPreferenceUpdateInput = {};
    if (dto.muted !== undefined) {
      data.muted = dto.muted;
      data.muteUntil =
        dto.muted && dto.durationSeconds
          ? new Date(Date.now() + dto.durationSeconds * 1000)
          : null;
    }
    if (dto.pinned !== undefined) {
      const existing = await this.pref(userId, conversationId);
      data.pinnedAt = dto.pinned ? (existing?.pinnedAt ?? new Date()) : null;
    }
    if (dto.unread !== undefined) {
      data.markedUnread = dto.unread;
      if (!dto.unread) {
        data.readAt = new Date();
        data.legacyUnreadCount = 0;
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockConversation(tx, userId, conversationId);
      if (!Array.isArray(locked) || !locked.length)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.conversationNotFoundShort'),
        );
      const existing = await tx.zaloConversationPreference.findUnique({
        where: { userId_conversationId: { userId, conversationId } },
      });
      if (dto.pinned === true) data.pinnedAt = existing?.pinnedAt ?? new Date();
      if (dto.unread === false) {
        const latest = await tx.zaloMessage.findFirst({
          where: { conversationId, inboxReceivedAt: { not: null } },
          orderBy: { inboxReceivedAt: 'desc' },
          select: { inboxReceivedAt: true },
        });
        data.readAt = new Date(
          Math.max(
            Date.now(),
            latest?.inboxReceivedAt?.getTime() ?? 0,
            existing?.readAt?.getTime() ?? 0,
          ),
        );
      }
      if (dto.unread !== undefined) {
        // Preserve updated_at: changing local read state is not message activity.
        await tx.$executeRaw(Prisma.sql`
          UPDATE zalo_conversations SET marked_unread_at = ${dto.unread ? new Date() : null}
          WHERE id = ${conversationId}
        `);
      }
      await tx.zaloConversationPreference.upsert({
        where: { userId_conversationId: { userId, conversationId } },
        create: {
          ...(data as Prisma.ZaloConversationPreferenceUncheckedCreateInput),
          userId,
          conversationId,
        },
        update: data,
      });
    });
    if (dto.unread === false) {
      await this.prisma.notification.updateMany({
        where: {
          userId,
          type: 'INBOX_MESSAGE',
          dedupeKey: conversationId,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
    }
    const result = {
      ...(await this.preferences(userId, conversationId)),
      mode: dto.syncToZalo ? 'NATIVE' : 'LOCAL',
    };
    this.events.emit(userId, 'conversation:update', {
      ...result,
      settings: result,
    });
    return result;
  }
  async shouldNotify(userId: string, conversationId: string) {
    return !isMuted(await this.pref(userId, conversationId));
  }
  async decorateConversations<
    T extends { conversationId?: string; id?: string },
  >(userId: string, rows: T[]) {
    if (!rows.length)
      return [] as (T &
        Awaited<ReturnType<typeof this.preferences>> & {
          preferences: Awaited<ReturnType<typeof this.preferences>>;
        })[];
    const ids = rows.map((row) => row.conversationId ?? row.id!);
    const owned = await this.prisma.zaloConversation.findMany({
      where: { id: { in: ids }, account: { userId } },
      select: { id: true, accountId: true, markedUnreadAt: true },
    });
    const owners = new Map(owned.map((row) => [row.id, row.accountId]));
    const markers = new Map(owned.map((row) => [row.id, row.markedUnreadAt]));
    if (ids.some((id) => !owners.has(id)))
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFoundShort'),
      );
    const prefs = await this.prisma.zaloConversationPreference.findMany({
      where: { userId, conversationId: { in: ids } },
    });
    const byId = new Map(prefs.map((p) => [p.conversationId, p]));
    const totals = new Map<string, number>();
    const CHUNK_SIZE = 500;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      const counts = await this.prisma.$queryRaw<
        { conversationId: string; cnt: bigint | number }[]
      >(Prisma.sql`
        SELECT m.conversation_id AS conversationId, COUNT(*) AS cnt
        FROM zalo_messages m
        LEFT JOIN zalo_conversation_preferences p
          ON p.conversation_id = m.conversation_id AND p.user_id = ${userId}
        WHERE m.conversation_id IN (${Prisma.join(chunk)})
          AND m.is_from_self = 0
          AND m.hidden_for_self_at IS NULL
          AND m.deleted_at IS NULL
          AND m.undone_at IS NULL
          AND m.inbox_received_at IS NOT NULL
          AND (p.read_at IS NULL OR m.inbox_received_at > p.read_at)
        GROUP BY m.conversation_id
      `);
      for (const row of counts) {
        totals.set(row.conversationId, Number(row.cnt));
      }
    }
    return rows.map((row) => {
      const conversationId = row.conversationId ?? row.id!;
      const p = byId.get(conversationId);
      const unreadCount = Math.max(
        p?.markedUnread ? 1 : 0,
        (totals.get(conversationId) ?? 0) + (p?.legacyUnreadCount ?? 0),
      );
      const settings = {
        conversationId,
        sourceAccountId: owners.get(conversationId)!,
        mode: 'LOCAL',
        muted: isMuted(p ?? null),
        notificationsEnabled: !isMuted(p ?? null),
        muteUntil: p?.muteUntil?.toISOString() ?? null,
        pinned: Boolean(p?.pinnedAt),
        pinnedAt: p?.pinnedAt?.toISOString() ?? null,
        unread: Boolean(p?.markedUnread || unreadCount),
        markedUnread: p?.markedUnread ?? false,
        unreadCount,
        markedUnreadAt: markers.get(conversationId)?.toISOString() ?? null,
        readAt: p?.readAt?.toISOString() ?? null,
        updatedAt: p?.updatedAt?.toISOString() ?? null,
        unreadScope: 'STORED_LIVE_MESSAGES_PLUS_LEGACY_BASELINE',
      };
      return { ...row, ...settings, preferences: settings };
    });
  }

  async ingestReceipt(event: ZaloPersonalReceiptEvent) {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { userId: event.userId, connectionId: event.connectionId },
      select: { id: true, externalUserId: true },
    });
    if (!account || !event.providerMessageId || !event.threadId) return;
    let changed = false;
    for (const recipientId of [...new Set(event.recipientIds)].filter(
      (id) => id && id !== account.externalUserId,
    )) {
      try {
        await this.prisma.zaloMessageReceipt.create({
          data: {
            accountId: account.id,
            eventKey: hash([
              event.threadType,
              event.threadId,
              event.providerMessageId,
              recipientId,
              event.kind,
            ]),
            threadId: event.threadId,
            threadType: event.threadType,
            providerMessageId: event.providerMessageId,
            recipientId,
            kind: event.kind,
          },
        });
        changed = true;
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
      }
    }
    if (!changed) return;
    const message = await this.prisma.zaloMessage.findFirst({
      where: {
        zaloMessageId: event.providerMessageId,
        isFromSelf: true,
        conversation: {
          accountId: account.id,
          threadId: event.threadId,
          threadType: event.threadType,
        },
      },
      select: { id: true, conversationId: true },
    });
    // A receipt before the message stays durable; GET decorates it when the echo arrives.
    if (message) {
      const delivery = await this.messageState(event.userId, message.id);
      this.events.emit(event.userId, 'message:status', {
        statusType: 'DELIVERY',
        conversationId: message.conversationId,
        ...delivery,
      });
      this.events.emit(event.userId, 'message:update', {
        conversationId: message.conversationId,
        messageId: event.providerMessageId,
        localMessageId: message.id,
        sourceAccountId: account.id,
        statusChanged: true,
        delivery,
      });
    }
  }
  async messageState(userId: string, messageId: string) {
    const row = await this.prisma.zaloMessage.findFirst({
      where: { id: messageId, conversation: { account: { userId } } },
      include: {
        conversation: {
          select: { accountId: true, threadId: true, threadType: true },
        },
      },
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    const receipts = row.isFromSelf
      ? await this.prisma.zaloMessageReceipt.findMany({
          where: {
            accountId: row.conversation.accountId,
            threadId: row.conversation.threadId,
            threadType: row.conversation.threadType,
            providerMessageId: row.zaloMessageId,
          },
        })
      : [];
    return {
      ...projectReceipts(
        row.id,
        row.isFromSelf,
        row.conversation.threadType,
        receipts,
      ),
      providerMessageId: row.zaloMessageId,
      sourceAccountId: row.conversation.accountId,
      threadType: row.conversation.threadType,
    };
  }
  async decorateMessages<T extends { messageId: string }>(
    userId: string,
    rows: T[],
  ) {
    if (!rows.length)
      return [] as (T & { delivery: ReturnType<typeof projectReceipts> })[];

    // Chunk queries so large batches never hit MariaDB's 65,535 placeholder
    // limit (MysqlError 1390). Each receipt OR branch binds 4 parameters.
    const MESSAGE_ID_CHUNK = 1_000;
    const RECEIPT_OR_CHUNK = 500;
    const messageIds = rows.map((r) => r.messageId);
    const messages = [];
    for (let i = 0; i < messageIds.length; i += MESSAGE_ID_CHUNK) {
      const chunk = await this.prisma.zaloMessage.findMany({
        where: {
          id: { in: messageIds.slice(i, i + MESSAGE_ID_CHUNK) },
          conversation: { account: { userId } },
        },
        include: {
          conversation: {
            select: { accountId: true, threadId: true, threadType: true },
          },
        },
      });
      messages.push(...chunk);
    }

    const outgoing = messages.filter((m) => m.isFromSelf);
    const receiptsByKey = new Map<
      string,
      Awaited<ReturnType<typeof this.prisma.zaloMessageReceipt.findMany>>
    >();
    const receiptKey = (
      accountId: string,
      threadId: string,
      threadType: string,
      providerMessageId: string,
    ) => `${accountId}\0${threadId}\0${threadType}\0${providerMessageId}`;

    for (let i = 0; i < outgoing.length; i += RECEIPT_OR_CHUNK) {
      const slice = outgoing.slice(i, i + RECEIPT_OR_CHUNK);
      const chunk = await this.prisma.zaloMessageReceipt.findMany({
        where: {
          OR: slice.map((m) => ({
            accountId: m.conversation.accountId,
            threadId: m.conversation.threadId,
            threadType: m.conversation.threadType,
            providerMessageId: m.zaloMessageId,
          })),
        },
      });
      for (const r of chunk) {
        const key = receiptKey(
          r.accountId,
          r.threadId,
          r.threadType,
          r.providerMessageId,
        );
        const bucket = receiptsByKey.get(key);
        if (bucket) bucket.push(r);
        else receiptsByKey.set(key, [r]);
      }
    }

    const states = new Map(
      messages.map((m) => [
        m.id,
        projectReceipts(
          m.id,
          m.isFromSelf,
          m.conversation.threadType,
          receiptsByKey.get(
            receiptKey(
              m.conversation.accountId,
              m.conversation.threadId,
              m.conversation.threadType,
              m.zaloMessageId,
            ),
          ) ?? [],
        ),
      ]),
    );
    return rows.map((row) => {
      const delivery = states.get(row.messageId);
      if (!delivery)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.messageNotFound'),
        );
      return { ...row, delivery };
    });
  }

  async sendStatus(userId: string, requestId: string) {
    const row = await this.prisma.zaloMessageSendAttempt.findFirst({
      where: {
        userId,
        requestId,
        accountId: {
          in: (
            await this.prisma.zaloPersonalConnection.findMany({
              where: { userId },
              select: { id: true },
            })
          ).map((a) => a.id),
        },
      },
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.sendTaskNotFound'),
      );
    return {
      statusType: 'SEND_ATTEMPT' as const,
      requestId,
      sourceAccountId: row.accountId,
      threadId: row.threadId,
      status:
        row.status === 'SENDING' && Date.now() - row.createdAt.getTime() > 20000
          ? 'UNCERTAIN'
          : row.status,
      sent: row.status === 'SENT',
      messageId: row.providerMessageId,
      errorCode: row.errorCode,
      updatedAt: row.updatedAt.toISOString(),
      confirmationSource:
        row.status === 'SIMULATED'
          ? 'LOCAL_DEMO'
          : row.providerMessageId
            ? 'ZALO_PROVIDER_RESPONSE'
            : null,
    };
  }
  async simulateDemoSend(
    userId: string,
    accountId: string,
    threadId: string,
    requestId: string,
    text: string,
  ) {
    if (!localDemoDatabaseEnabled('ZALO_INBOX_LOCAL_DEMO_REPLIES'))
      return undefined;
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: {
        id: accountId,
        userId,
        status: 'EXPIRED',
        connectionId: null,
        encryptedCredential: null,
        externalUserId: { startsWith: 'local-zalo-inbox-demo-v1:' },
      },
      select: { externalUserId: true, displayName: true },
    });
    const demo = /^(local-zalo-inbox-demo-v1:[^:]+):account$/.exec(
      account?.externalUserId ?? '',
    );
    if (!account || !demo) return undefined;
    if (!threadId.startsWith(demo[1] + ':thread-'))
      throw new NotFoundException();
    const conversation = await this.prisma.zaloConversation.findUnique({
      where: { accountId_threadId: { accountId, threadId } },
      select: { id: true },
    });
    if (!conversation) throw new NotFoundException();

    const payloadHash = hash(['LOCAL_DEMO', accountId, threadId, text]);
    const messageId = `local-zalo-demo-reply:${userId}:${requestId}`;
    const created = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.zaloMessageSendAttempt.createMany({
        data: {
          userId,
          accountId,
          threadId,
          requestId,
          payloadHash,
          status: 'SIMULATED',
          providerMessageId: messageId,
        },
        skipDuplicates: true,
      });
      if (!count) {
        const saved = await tx.zaloMessageSendAttempt.findUniqueOrThrow({
          where: { userId_requestId: { userId, requestId } },
        });
        if (saved.status !== 'SIMULATED' || saved.payloadHash !== payloadHash)
          throw new ConflictException(
            I18nContext.current()!.t('zalo.requestIdAlreadyUsedForContent'),
          );
        return false;
      }
      const sentAt = new Date();
      await tx.zaloMessage.create({
        data: {
          conversationId: conversation.id,
          zaloMessageId: messageId,
          body: text,
          senderId: account.externalUserId,
          senderName: account.displayName,
          isFromSelf: true,
          messageType: 'webchat',
          sentAt,
        },
      });
      await tx.zaloConversation.updateMany({
        where: {
          id: conversation.id,
          OR: [{ lastMessageAt: null }, { lastMessageAt: { lte: sentAt } }],
        },
        data: {
          lastMessage: text,
          lastMessageAt: sentAt,
          lastMessageFromSelf: true,
        },
      });
      return true;
    });
    const result = await this.sendStatus(userId, requestId);
    if (created) {
      this.events.emit(userId, 'conversation:update', {
        conversationId: conversation.id,
        sourceAccountId: accountId,
        threadId,
      });
    }
    return result;
  }

  async send(
    userId: string,
    accountId: string,
    threadId: string,
    requestId: string,
    payload: unknown,
    work: () => Promise<{ messageId: string | null }>,
  ) {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, status: true, connectionId: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.accountNotFound'),
      );
    const payloadHash = hash([accountId, threadId, payload]);
    try {
      await this.prisma.zaloMessageSendAttempt.create({
        data: {
          userId,
          accountId,
          threadId,
          requestId,
          payloadHash,
          status: 'SENDING',
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const existing = await this.prisma.zaloMessageSendAttempt.findUnique({
        where: { userId_requestId: { userId, requestId } },
      });
      if (
        existing?.payloadHash !== payloadHash &&
        !(
          existing &&
          (await this.matchesConfirmedLegacyMentions(
            existing,
            accountId,
            threadId,
            payload,
          ))
        )
      )
        throw new ConflictException(
          I18nContext.current()!.t('zalo.requestIdAlreadyUsedForContent'),
        );
      return this.sendStatus(userId, requestId);
    }
    const publish = async (
      status: string,
      messageId: string | null,
      errorCode: string | null,
    ) => {
      await this.prisma.zaloMessageSendAttempt.updateMany({
        where: { userId, requestId, status: { in: ['SENDING', 'UNCERTAIN'] } },
        data: { status, providerMessageId: messageId, errorCode },
      });
      const result = await this.sendStatus(userId, requestId);
      this.events.emit(userId, 'message:status', { ...result });
      return result;
    };
    this.events.emit(userId, 'message:status', {
      ...(await this.sendStatus(userId, requestId)),
    });
    if (!isZaloStatusUsable(account.status) || !account.connectionId)
      return publish('FAILED', null, 'ZALO_ACCOUNT_OFFLINE');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const task = Promise.resolve()
      .then(work)
      .then(
        (result) => {
          const messageId = confirmedZaloMessageId(result.messageId);
          return publish(
            messageId ? 'SENT' : 'UNCERTAIN',
            messageId,
            messageId ? null : 'CONFIRMATION_UNKNOWN',
          );
        },
        (error: unknown) => {
          if (error instanceof ZaloConfirmedSendPersistenceError) {
            return publish(
              'SENT',
              error.providerMessageId,
              'LOCAL_PERSISTENCE_FAILED',
            );
          }
          if (error instanceof ZaloUpstreamHttpError) {
            const status = error.upstreamStatus;
            const rejected = status >= 400 && status < 500 && status !== 408;
            return publish(
              rejected ? 'FAILED' : 'UNCERTAIN',
              null,
              status === 429
                ? 'ZALO_RATE_LIMITED'
                : `ZALO_UPSTREAM_HTTP_${status}`,
            );
          }
          if (error instanceof HttpException && error.getStatus() === 429) {
            return publish('FAILED', null, 'ZALO_RATE_LIMITED');
          }
          const code = (error as { code?: unknown })?.code;
          if (code === ZALO_CANNOT_MESSAGE_PROVIDER_CODE)
            return publish('FAILED', null, ZALO_RECIPIENT_CANNOT_MESSAGE);
          const rejected =
            typeof code === 'number' && Number.isFinite(code) && code !== 0;
          return publish(
            rejected ? 'FAILED' : 'UNCERTAIN',
            null,
            rejected ? 'ZALO_REJECTED' : 'CONFIRMATION_UNKNOWN',
          );
        },
      );
    try {
      return await Promise.race([
        task,
        new Promise<Awaited<ReturnType<typeof this.sendStatus>>>(
          (resolve, reject) => {
            timer = setTimeout(() => {
              void publish('UNCERTAIN', null, 'CONFIRMATION_UNKNOWN').then(
                resolve,
                reject,
              );
            }, 20000);
          },
        ),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Older hashes omitted mentions. Replay only when a stored outgoing message
   * proves those mentions; unknown outcomes and changed mentions still conflict.
   */
  private async matchesConfirmedLegacyMentions(
    existing: {
      payloadHash: string;
      status: string;
      providerMessageId: string | null;
    },
    accountId: string,
    threadId: string,
    payload: unknown,
  ): Promise<boolean> {
    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      existing.status !== 'SENT' ||
      !existing.providerMessageId
    )
      return false;
    const { mentions, ...legacyPayload } = payload as Record<string, unknown>;
    if (
      !Array.isArray(mentions) ||
      !mentions.length ||
      hash([accountId, threadId, legacyPayload]) !== existing.payloadHash
    )
      return false;
    const message = await this.prisma.zaloMessage.findFirst({
      where: {
        zaloMessageId: existing.providerMessageId,
        isFromSelf: true,
        conversation: { accountId, threadId },
      },
      select: { mentions: true },
    });
    const normalize = (value: unknown) =>
      Array.isArray(value)
        ? value.map(
            (m: { pos?: unknown; uid?: unknown; len?: unknown } | null) => [
              m?.pos,
              m?.uid,
              m?.len,
            ],
          )
        : null;
    return (
      !!message &&
      Array.isArray(message.mentions) &&
      hash(normalize(message.mentions)) === hash(normalize(mentions))
    );
  }
}

export function projectReceipts(
  messageId: string,
  outgoing: boolean,
  threadType: string,
  rows: { recipientId: string; kind: string; observedAt: Date }[],
) {
  const seenBy = [
    ...new Set(rows.filter((r) => r.kind === 'SEEN').map((r) => r.recipientId)),
  ].sort();
  const deliveredTo = [
    ...new Set(
      rows
        .filter((r) => r.kind === 'DELIVERED' || r.kind === 'SEEN')
        .map((r) => r.recipientId),
    ),
  ].sort();
  return {
    messageId,
    status: !outgoing
      ? 'RECEIVED'
      : seenBy.length
        ? 'SEEN'
        : deliveredTo.length
          ? 'DELIVERED'
          : 'SENT',
    seenBy,
    deliveredTo,
    source: rows.length ? 'ZALO_LISTENER' : 'STORED_MESSAGE',
    receiptTimestampSource: 'LOCAL_OBSERVATION',
    groupReadScope: threadType === 'GROUP' ? 'OBSERVED_MEMBERS_ONLY' : null,
    allMembersSeen: null,
    customerReadConfirmed: outgoing && seenBy.length > 0,
    deliveredAt: latestObservation(rows, ['DELIVERED', 'SEEN']),
    seenAt: latestObservation(rows, ['SEEN']),
  };
}

function latestObservation(
  rows: { kind: string; observedAt: Date }[],
  kinds: string[],
): string | null {
  const times = rows
    .filter((row) => kinds.includes(row.kind))
    .map((row) => row.observedAt.getTime())
    .filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}
