import {
  confirmedZaloMessageId,
  ZaloConfirmedSendPersistenceError,
} from '../zalo-personal/zalo-send-confirmation';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Prisma, ZaloThreadType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
  ZaloPersonalFriendRequestOutcome,
  ZaloPersonalGroupMember,
  ZaloPersonalGroupSummary,
  ZaloPersonalIncomingMessage,
  ZaloPersonalOutgoingAttachment,
  ZaloPersonalRecentInbox,
  ZaloPersonalReactionEvent,
  ZaloPersonalSeenEvent,
  ZaloPersonalUndoEvent,
  ZaloThreadKind,
} from '../zalo-personal/zalo-personal.connector';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { callOf } from './zalo-inbox-query.service';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { ZaloGroupMembersService } from '../zalo-personal/zalo-group-members.service';
import { I18nContext } from 'nestjs-i18n';

/** Default "kết bạn" message when the caller doesn't supply their own. */
const DEFAULT_FRIEND_REQUEST_MESSAGE = 'Xin chào, mình kết bạn nhé!';

/**
 * Retained only so older clients keep recognising the string. Nothing
 * throws it any more: a nick that is `RECONNECTING` is waited out, never
 * failed — see `zalo-connection-status.ts`.
 *
 * @deprecated `RECONNECTING` is not an error condition.
 */
export const ZALO_RECONNECTING_CODE = 'ZALO_RECONNECTING';

/**
 * Machine-readable code for the 503 thrown when a nick's stored session has
 * `EXPIRED` — unlike `RECONNECTING`, this never resolves on its own: the
 * token is dead and the frontend must tell the user to re-scan a QR code
 * rather than silently retrying.
 */
export const ZALO_EXPIRED_CODE = 'ZALO_EXPIRED';

export interface ZaloContactSearchResult {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  isFriend: boolean;
  isRequested: boolean;
  isRequesting: boolean;
}

/**
 * How long a group's member list is trusted before `ingestSeen` re-fetches
 * it. "đã xem" receipts can arrive in bursts (several members reading at
 * once), and every member in one burst shares the same `getGroupInfo` call —
 * this just stops a slow trickle of receipts from re-fetching on every one.
 */
const GROUP_MEMBER_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * How many pages of the account-wide timeline to walk back per thread kind,
 * per sync call. Each page is one websocket round trip; this is a safety
 * valve against hammering Zalo in one run, not the real stopping point —
 * that is `HISTORY_WINDOW_DAYS` below. A sync that is still inside the
 * 30-day window when this budget runs out simply resumes on the next call,
 * same as before.
 */
const TIMELINE_PAGES = 20;

/**
 * How far back the timeline walk backfills history. Once a page's oldest
 * message is older than this, the walk stops and marks that thread kind
 * exhausted — "old enough" is treated the same as "no more messages", so a
 * later sync does not keep re-requesting history beyond the window.
 */
const HISTORY_WINDOW_DAYS = 30;

/** Cap on profile lookups per sync — one Zalo request each. */
const PROFILE_REFRESH_LIMIT = 100;
const GROUP_HISTORY_THREADS_PER_SYNC = 10;
const GROUP_HISTORY_PAGE_SIZE = 50;
const GROUP_HISTORY_PAGES_PER_SYNC = 5;
const CONVERSATION_HISTORY_PAGES_ON_DEMAND = 20;
/** Group metadata is bulk-refreshed on manual inbox sync, at most every 6h. */
const GROUP_METADATA_TTL_MS = 6 * 60 * 60 * 1000;

export interface ZaloInboxSyncResult {
  accountId: string;
  groupsSynced: number;
  /** Threads the timeline walk touched, including 1-1 chats. */
  threadsDiscovered: number;
  /** Messages newly written; already-stored history is not re-counted. */
  messagesSynced: number;
  profilesRefreshed: number;
  aliasesSynced: number;
  syncedAt: string;
  /**
   * True since the sync walks Zalo's own websocket timeline, which returns
   * old 1-1 messages as well as group ones. Kept in the response because the
   * UI used to tell users the opposite.
   */
  directChatHistorySupported: true;
  failures: Array<{ threadId: string; message: string }>;
}

/** What the chat list shows once its latest message has been recalled. */
const UNDONE_LABEL = '[Tin nhắn đã được thu hồi]';

/** What a chat list shows for a message that carries no text of its own. */
const NON_TEXT_LABELS: Record<string, string> = {
  'chat.photo': '[Hình ảnh]',
  'chat.sticker': '[Sticker]',
  'chat.video.msg': '[Video]',
  'chat.voice': '[Tin nhắn thoại]',
  'share.file': '[Tệp]',
  'chat.recommended': '[Danh thiếp]',
  'chat.location.new': '[Vị trí]',
};

@Injectable()
export class ZaloInboxSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ZaloInboxSyncService.name);
  private readonly recoveryTimers = new Map<string, NodeJS.Timeout>();
  private readonly accountSyncs = new Map<
    string,
    Promise<ZaloInboxSyncResult>
  >();
  private readonly manualSyncCooldown = new Map<string, number>();
  private readonly recoveryCooldown = new Map<string, number>();
  private recoveryQueue = Promise.resolve();
  private stopping = false;
  private readonly ingestQueues = new Map<string, Promise<void>>();
  private ingestPending = 0;
  private enqueueIncoming(message: ZaloPersonalIncomingMessage): void {
    if (this.stopping) return;
    if (this.ingestPending >= 2_000) {
      this.logger.warn('Zalo ingest queue full; recovery backfill is required');
      return;
    }
    this.ingestPending += 1;
    const key = message.userId + ':' + message.connectionId;
    const previous = this.ingestQueues.get(key) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(async () => {
        for (let attempt = 0; attempt < 4 && !this.stopping; attempt++) {
          try {
            await this.ingest(message);
            return;
          } catch {
            if (attempt === 3) {
              this.logger.warn(
                'Zalo ingest persistence failed after bounded retries; backfill required',
              );
              return;
            }
            await new Promise<void>((resolve) =>
              setTimeout(resolve, 500 * 2 ** attempt),
            );
          }
        }
      })
      .finally(() => {
        this.ingestPending -= 1;
        if (this.ingestQueues.get(key) === task) this.ingestQueues.delete(key);
      });
    this.ingestQueues.set(key, task);
  }
  private readonly unsubscribes: Array<() => void> = [];
  private readonly groupMemberCache = new Map<
    string,
    { members: ZaloPersonalGroupMember[]; fetchedAt: number }
  >();
  /**
   * USER history is an account-wide websocket queue. A page can advance far
   * beyond one thread without yielding a message for it, so the oldest stored
   * message is not a sufficient continuation cursor. Keep the actual global
   * cursor between explicit backfill calls without adding a database column.
   */
  private readonly conversationBackfillCursors = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly notifications: NotificationsService,
    private readonly events: ZaloInboxEventsService,
    private readonly groupMembers?: ZaloGroupMembersService,
    @Optional() private readonly state?: ZaloInboxStateService,
  ) {}

  // Module init, not application bootstrap: ZaloInboxCron re-opens sessions
  // at bootstrap, and anything those sessions deliver has to find a
  // subscriber already in place.
  onModuleInit(): void {
    if (this.connector.onConnectionState)
      this.unsubscribes.push(
        this.connector.onConnectionState((event) => {
          const updatedAt = new Date().toISOString();
          void this.prisma.zaloPersonalConnection
            .findFirst({
              where: { userId: event.userId, connectionId: event.connectionId },
              select: { id: true },
            })
            .then((account) => {
              if (account && !this.stopping)
                this.events.emit(event.userId, 'connection:update', {
                  sourceAccountId: account.id,
                  connectionId: event.connectionId,
                  status: event.state,
                  updatedAt,
                });
            })
            .catch(() =>
              this.logger.warn('Zalo connection event lookup failed'),
            );
          // Only a *completed* reconnect should trigger a catch-up sync;
          // RECONNECTING simply means the timer waits one more beat. It is
          // not treated as a failure anywhere else — see
          // `zalo-connection-status.ts`.
          if (event.state !== 'CONNECTED') {
            const timer = this.recoveryTimers.get(event.connectionId);
            if (timer) clearTimeout(timer);
            this.recoveryTimers.delete(event.connectionId);
            return;
          }
          if (this.recoveryTimers.has(event.connectionId)) return;
          const timer = setTimeout(() => {
            this.recoveryTimers.delete(event.connectionId);
            this.recoveryQueue = this.recoveryQueue
              .then(async () => {
                if (this.stopping) return;
                const account =
                  await this.prisma.zaloPersonalConnection.findFirst({
                    where: {
                      userId: event.userId,
                      connectionId: event.connectionId,
                      status: 'CONNECTED',
                    },
                    select: { id: true },
                  });
                if (
                  !account ||
                  (this.recoveryCooldown.get(account.id) ?? 0) > Date.now()
                )
                  return;
                this.recoveryCooldown.set(account.id, Date.now() + 60_000);
                const result = await this.syncAccount(
                  event.userId,
                  account.id,
                  true,
                );
                this.events.emit(event.userId, 'sync:status', {
                  sourceAccountId: account.id,
                  status: result.failures.length ? 'PARTIAL' : 'COMPLETED',
                  messagesSynced: result.messagesSynced,
                  coverage: 'PROVIDER_AVAILABLE_HISTORY_ONLY',
                  completeHistory: false,
                });
                this.events.emit(event.userId, 'conversation:update', {
                  sourceAccountId: account.id,
                  syncCompleted: true,
                });
              })
              .catch(() =>
                this.logger.warn(
                  'Zalo recovery backfill failed; no history completeness inferred',
                ),
              );
          }, 5_000);
          timer.unref();
          this.recoveryTimers.set(event.connectionId, timer);
        }),
      );
    this.unsubscribes.push(
      this.connector.onMessage((message) => {
        this.enqueueIncoming(message);
      }),
      this.connector.onUndo((event) => {
        void this.ingestUndo(event).catch(() =>
          this.logger.error(
            `Zalo undo ingest failed: UPSTREAM_OR_PERSISTENCE_ERROR`,
            undefined,
          ),
        );
      }),
      this.connector.onReaction((event) => {
        void this.ingestReaction(event).catch(() =>
          this.logger.error(
            `Zalo reaction ingest failed: UPSTREAM_OR_PERSISTENCE_ERROR`,
            undefined,
          ),
        );
      }),
      this.connector.onSeen((event) => {
        void this.ingestSeen(event).catch((error: Error) =>
          this.logger.error(
            `Zalo seen ingest failed: ${error.message}`,
            error.stack,
          ),
        );
      }),
    );
  }

  onModuleDestroy(): void {
    this.stopping = true;
    for (const timer of this.recoveryTimers.values()) clearTimeout(timer);
    this.recoveryTimers.clear();
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes.length = 0;
  }

  /**
   * Writes one message the live listener delivered, counting it as unread
   * when it came from the other side.
   */
  async ingest(event: ZaloPersonalIncomingMessage): Promise<void> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { connectionId: event.connectionId, userId: event.userId },
      select: { id: true },
    });
    if (!account) return;

    const conversationId = await this.resolveConversation(account.id, event);
    const created = await this.persistMessage(conversationId, event, {
      countUnread: true,
    });
    const persistedAt = new Date();
    if (created) {
      const transportLatencyMs = Math.max(
        0,
        event.receivedAt.getTime() - event.sentAt.getTime(),
      );
      const backendProcessingMs = Math.max(
        0,
        persistedAt.getTime() - event.receivedAt.getTime(),
      );
      this.logger.log(
        `Zalo realtime ${event.messageId}: transport=${transportLatencyMs}ms persist=${backendProcessingMs}ms`,
      );
      const common = {
        accountId: account.id,
        conversationId,
        threadId: event.threadId,
        threadType: event.threadType,
        messageId: event.messageId,
        sentAt: event.sentAt.toISOString(),
        receivedAt: event.receivedAt.toISOString(),
        persistedAt: persistedAt.toISOString(),
        transportLatencyMs,
        backendProcessingMs,
        // Tells apart an incoming message from one of our own sends, which
        // share the `message:new` type — outbound webhooks split the two.
        direction: 'in' as const,
      };
      this.events.emit(event.userId, 'message:new', common);
      this.events.emit(event.userId, 'conversation:update', common);
    } else if (event.messageType === 'chat.sticker') {
      // A recent/history row may already exist with only {id, catId, type};
      // the live echo upgrades it with renderable CDN metadata.
      this.events.emit(event.userId, 'message:update', {
        conversationId,
        threadId: event.threadId,
        messageId: event.messageId,
      });
    }

    // Only the live listener notifies — never the timeline/history backfill
    // walk in `syncTimeline`, which would otherwise spam old messages as
    // "new" the first time a nick's history is pulled.
    if (
      created &&
      !event.isSelf &&
      (!this.state ||
        (await this.state.shouldNotify(event.userId, conversationId)))
    ) {
      await this.notifications.upsertUnread({
        userId: event.userId,
        type: 'INBOX_MESSAGE',
        dedupeKey: conversationId,
        title: event.senderName ?? 'Zalo',
        body:
          event.body ||
          labelFor(event.messageType, event.attachment) ||
          '[Tin nhắn]',
        link: `/workspace/zalo?conversation=${conversationId}`,
        data: { source: 'ZALO', conversationId },
      });
    }
  }

  /**
   * Marks the message a recall notification refers to.
   *
   * The row is kept and flagged rather than deleted, so the thread still shows
   * that something was sent and then taken back — which is what Zalo itself
   * does. A recall for a message we never stored is ignored: there is nothing
   * to show, and inventing a placeholder would be worse than silence.
   */
  async ingestUndo(event: ZaloPersonalUndoEvent): Promise<void> {
    const undone = await this.prisma.zaloMessage.updateMany({
      where: {
        zaloMessageId: event.messageId,
        undoneAt: null,
        conversation: {
          threadId: event.threadId,
          account: {
            connectionId: event.connectionId,
            userId: event.userId,
          },
        },
      },
      data: { undoneAt: event.undoneAt },
    });
    if (undone.count === 0) return;

    // The chat list would otherwise keep quoting text that no longer exists.
    await this.prisma.zaloConversation.updateMany({
      where: {
        threadId: event.threadId,
        account: { connectionId: event.connectionId, userId: event.userId },
      },
      data: { lastMessage: UNDONE_LABEL },
    });
    this.events.emit(event.userId, 'undo', {
      threadId: event.threadId,
      messageId: event.messageId,
      undoneAt: event.undoneAt.toISOString(),
    });
    this.events.emit(event.userId, 'message:update', {
      threadId: event.threadId,
      messageId: event.messageId,
    });
    this.events.emit(event.userId, 'conversation:update', {
      threadId: event.threadId,
    });
  }

  /**
   * Applies a reaction ("cảm xúc") notification to the message it targets.
   *
   * An empty `icon` (`Reactions.NONE`) means the person removed their
   * reaction, so that row is deleted rather than stored as a reaction with
   * no icon. A reaction for a message we never stored (e.g. older than our
   * history) is dropped — there is nothing to attach it to.
   */
  async ingestReaction(event: ZaloPersonalReactionEvent): Promise<void> {
    const message = await this.prisma.zaloMessage.findFirst({
      where: {
        zaloMessageId: event.messageId,
        conversation: {
          threadId: event.threadId,
          account: { connectionId: event.connectionId, userId: event.userId },
        },
      },
      select: { id: true, conversationId: true },
    });
    if (!message) return;

    if (!event.icon) {
      await this.prisma.zaloMessageReaction.deleteMany({
        where: { messageId: message.id, senderId: event.senderId },
      });
      this.events.emit(event.userId, 'reaction', {
        conversationId: message.conversationId,
        messageId: event.messageId,
        senderId: event.senderId,
        icon: '',
      });
      return;
    }

    await this.prisma.zaloMessageReaction.upsert({
      where: {
        messageId_senderId: { messageId: message.id, senderId: event.senderId },
      },
      create: {
        messageId: message.id,
        senderId: event.senderId,
        senderName: event.senderName,
        icon: event.icon,
        isFromSelf: event.isSelf,
        reactedAt: event.reactedAt,
      },
      update: {
        senderName: event.senderName,
        icon: event.icon,
        reactedAt: event.reactedAt,
      },
    });

    this.events.emit(event.userId, 'reaction', {
      conversationId: message.conversationId,
      messageId: event.messageId,
      senderId: event.senderId,
      icon: event.icon,
    });
  }

  /**
   * Records that the peer (1-1) or a member (group) has now seen one of our
   * own messages ("đã xem").
   *
   * `peerSeenMessageId`/`peerSeenAt` only have room for one person — fine for
   * a 1-1 chat, and kept updated for a group too so existing callers of it
   * keep working, but a group's real per-member state lives in
   * `zaloConversationSeenBy`, one row per `event.seenUids` entry. There is no
   * per-message seen flag either way, since Zalo itself only ever reports
   * "seen up through this message id", not a receipt per message. A
   * conversation we have never heard of (e.g. the seen event arrived for a
   * thread predating this feature) is ignored: there is nothing to attach it
   * to.
   */
  async ingestSeen(event: ZaloPersonalSeenEvent): Promise<void> {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: {
        threadId: event.threadId,
        account: { connectionId: event.connectionId, userId: event.userId },
      },
      select: { id: true },
    });
    if (!conversation) return;

    await this.prisma.zaloConversation.update({
      where: { id: conversation.id },
      data: {
        peerSeenMessageId: event.messageId,
        peerSeenAt: event.seenAt,
      },
    });

    if (event.threadType !== 'GROUP' || !event.seenUids?.length) return;

    for (const uid of event.seenUids) {
      const member = await this.resolveGroupMember(
        event.connectionId,
        event.threadId,
        uid,
      );
      await this.prisma.zaloConversationSeenBy.upsert({
        where: {
          conversationId_memberId: {
            conversationId: conversation.id,
            memberId: uid,
          },
        },
        create: {
          conversationId: conversation.id,
          memberId: uid,
          memberName: member?.name ?? null,
          avatarUrl: member?.avatarUrl ?? null,
          seenMessageId: event.messageId,
          seenAt: event.seenAt,
        },
        update: {
          memberName: member?.name ?? null,
          avatarUrl: member?.avatarUrl ?? null,
          seenMessageId: event.messageId,
          seenAt: event.seenAt,
        },
      });
    }
  }

  /**
   * Looks up one group member's name/avatar, via a per-thread cache of
   * `fetchGroupMembers` — see `GROUP_MEMBER_CACHE_TTL_MS`. Returns null for
   * an unknown member or when the lookup itself fails; either way the seen
   * receipt is still stored, just without a label.
   */
  private async resolveGroupMember(
    connectionId: string,
    threadId: string,
    memberId: string,
  ): Promise<ZaloPersonalGroupMember | null> {
    const cacheKey = `${connectionId}:${threadId}`;
    const cached = this.groupMemberCache.get(cacheKey);
    const isFresh =
      cached && Date.now() - cached.fetchedAt < GROUP_MEMBER_CACHE_TTL_MS;
    const members = isFresh
      ? cached.members
      : await this.connector.fetchGroupMembers(connectionId, threadId);
    if (!isFresh && members) {
      this.groupMemberCache.set(cacheKey, { members, fetchedAt: Date.now() });
    }
    return members?.find((candidate) => candidate.id === memberId) ?? null;
  }

  /**
   * `RECONNECTING` means a login is in flight after a process restart — it
   * resolves on its own, so it is **not** an error and never fails a
   * request here. The work proceeds, and the connection manager waits the
   * relogin out at the point a live `api` is needed
   * (`awaitConnectedRuntime`). See `zalo-connection-status.ts` for the rule
   * this implements.
   *
   * Only states that genuinely need the user — or that will never resolve
   * by themselves — are rejected below.
   */
  private assertAccountConnected(status: string): void {
    if (isZaloStatusUsable(status)) return;
    if (status === 'EXPIRED') {
      throw new ServiceUnavailableException({
        error: ZALO_EXPIRED_CODE,
        message:
          'Phiên đăng nhập Zalo đã hết hạn. Vui lòng quét lại mã QR trong Cài đặt để kết nối lại.',
      });
    }
    throw new ServiceUnavailableException({
      error: 'ZALO_SESSION_OFFLINE',
      message: 'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
    });
  }

  /**
   * Reacts to (or, passing an empty icon, un-reacts to) a message this user
   * can see. Needs the target's `clientMessageId` the same way recalling
   * does — a message stored before that field existed cannot be reacted to.
   */
  async reactToMessage(
    userId: string,
    messageRowId: string,
    icon: string,
  ): Promise<{ icon: string }> {
    const message = await this.prisma.zaloMessage.findFirst({
      where: { id: messageRowId, conversation: { account: { userId } } },
      select: {
        id: true,
        zaloMessageId: true,
        clientMessageId: true,
        conversation: {
          select: {
            threadId: true,
            threadType: true,
            account: {
              select: {
                id: true,
                connectionId: true,
                status: true,
                externalUserId: true,
              },
            },
          },
        },
      },
    });
    if (!message)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    if (!message.clientMessageId) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.messageMissingReactionInfo'),
      );
    }
    const { account } = message.conversation;
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }
    // Needed to key the local reaction row the same way a live echo of this
    // same action would (by the account's own Zalo uid) — otherwise the two
    // writes land as separate rows instead of one.
    if (!account.externalUserId) {
      throw new ServiceUnavailableException('Chưa xác định được nick Zalo.');
    }

    await this.connector.addReaction({
      connectionId: account.connectionId,
      threadId: message.conversation.threadId,
      threadType: message.conversation.threadType,
      messageId: message.zaloMessageId,
      clientMessageId: message.clientMessageId,
      icon,
    });

    const senderId = account.externalUserId;
    if (!icon) {
      await this.prisma.zaloMessageReaction.deleteMany({
        where: { messageId: message.id, senderId },
      });
    } else {
      await this.prisma.zaloMessageReaction.upsert({
        where: { messageId_senderId: { messageId: message.id, senderId } },
        create: {
          messageId: message.id,
          senderId,
          senderName: null,
          icon,
          isFromSelf: true,
          reactedAt: new Date(),
        },
        update: { icon, reactedAt: new Date() },
      });
    }
    return { icon };
  }

  /** Recalls a message this user sent, then flags it locally. */
  async undoMessage(
    userId: string,
    messageRowId: string,
  ): Promise<{ undoneAt: string }> {
    const message = await this.prisma.zaloMessage.findFirst({
      where: { id: messageRowId, conversation: { account: { userId } } },
      select: {
        id: true,
        zaloMessageId: true,
        clientMessageId: true,
        isFromSelf: true,
        undoneAt: true,
        sentAt: true,
        conversation: {
          select: {
            id: true,
            threadId: true,
            threadType: true,
            account: { select: { connectionId: true, status: true } },
          },
        },
      },
    });
    if (!message)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    if (message.undoneAt) {
      return { undoneAt: message.undoneAt.toISOString() };
    }
    if (!message.isFromSelf) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.recallOwnOnly'),
      );
    }
    // Zalo's undo endpoint needs both ids; a message stored before this
    // feature existed has no cliMsgId and cannot be recalled.
    if (!message.clientMessageId) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.messageMissingRecallInfo'),
      );
    }
    const { account } = message.conversation;
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }

    await this.connector.undoMessage({
      connectionId: account.connectionId,
      threadId: message.conversation.threadId,
      threadType: message.conversation.threadType,
      messageId: message.zaloMessageId,
      clientMessageId: message.clientMessageId,
    });

    const undoneAt = new Date();
    await this.prisma.zaloMessage.update({
      where: { id: message.id },
      data: { undoneAt },
    });
    await this.prisma.zaloConversation.updateMany({
      where: { id: message.conversation.id, lastMessageAt: message.sentAt },
      data: { lastMessage: UNDONE_LABEL },
    });
    // Zalo does not reliably echo our own recall back to this listener.
    const eventData = {
      conversationId: message.conversation.id,
      threadId: message.conversation.threadId,
      messageId: message.zaloMessageId,
      messageRowId: message.id,
    };
    this.events.emit(userId, 'undo', {
      ...eventData,
      undoneAt: undoneAt.toISOString(),
    });
    this.events.emit(userId, 'message:update', eventData);
    this.events.emit(userId, 'conversation:update', eventData);
    return { undoneAt: undoneAt.toISOString() };
  }

  /** Zalo-only deletion for this nick. Keep the original row for audit/replay. */
  async deleteMessageForMe(
    userId: string,
    messageRowId: string,
  ): Promise<{ hiddenForSelfAt: string }> {
    const message = await this.prisma.zaloMessage.findFirst({
      where: { id: messageRowId, conversation: { account: { userId } } },
      select: {
        id: true,
        conversationId: true,
        zaloMessageId: true,
        clientMessageId: true,
        senderId: true,
        hiddenForSelfAt: true,
        sentAt: true,
        conversation: {
          select: {
            threadId: true,
            threadType: true,
            account: { select: { connectionId: true, status: true } },
          },
        },
      },
    });
    if (!message)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    if (message.hiddenForSelfAt)
      return { hiddenForSelfAt: message.hiddenForSelfAt.toISOString() };
    if (!message.clientMessageId || !message.senderId)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.messageMissingZaloIdForDelete'),
      );
    const account = message.conversation.account;
    // A nick mid-relogin is not offline; the manager waits it out.
    if (!isZaloStatusUsable(account.status) || !account.connectionId)
      throw new ServiceUnavailableException('Tài khoản Zalo đang offline.');
    await this.connector.deleteMessageForMe({
      connectionId: account.connectionId,
      threadId: message.conversation.threadId,
      threadType: message.conversation.threadType,
      messageId: message.zaloMessageId,
      clientMessageId: message.clientMessageId,
      senderId: message.senderId,
    });
    const hiddenForSelfAt = new Date();
    await this.prisma.zaloMessage.update({
      where: { id: message.id },
      data: { hiddenForSelfAt },
    });
    const latest = await this.prisma.zaloMessage.findFirst({
      where: { conversationId: message.conversationId, hiddenForSelfAt: null },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      select: {
        body: true,
        messageType: true,
        attachment: true,
        isFromSelf: true,
        sentAt: true,
        undoneAt: true,
      },
    });
    await this.prisma.zaloConversation.updateMany({
      where: { id: message.conversationId, lastMessageAt: message.sentAt },
      data: {
        lastMessage: latest
          ? latest.undoneAt
            ? UNDONE_LABEL
            : (latest.body ?? labelFor(latest.messageType, latest.attachment))
          : null,
        lastMessageFromSelf: latest?.isFromSelf ?? false,
        lastMessageAt: latest?.sentAt ?? null,
      },
    });
    const eventData = {
      conversationId: message.conversationId,
      threadId: message.conversation.threadId,
      messageId: message.zaloMessageId,
      messageRowId: message.id,
    };
    this.events.emit(userId, 'message:update', {
      ...eventData,
      hiddenForSelfAt: hiddenForSelfAt.toISOString(),
    });
    this.events.emit(userId, 'conversation:update', eventData);
    return { hiddenForSelfAt: hiddenForSelfAt.toISOString() };
  }

  /**
   * Rebuilds one nick's inbox from Zalo, in three passes:
   *
   * 1. Zalo Web's current-inbox preload. It is the authoritative conversation
   *    list (USER and GROUP) and includes the latest payloads still in Zalo's
   *    preload window.
   * 2. The account-wide websocket timeline, used only as an older-history
   *    backfill after the current inbox is present.
   * 3. A name/avatar refresh for threads the live listener created unnamed.
   */
  async syncAccount(
    userId: string,
    accountId: string,
    recovery = false,
  ): Promise<ZaloInboxSyncResult> {
    const key = userId + ':' + accountId;
    const existing = this.accountSyncs.get(key);
    if (existing) return existing;
    if (!recovery && (this.manualSyncCooldown.get(key) ?? 0) > Date.now()) {
      throw new HttpException(
        'ZALO_SYNC_COOLDOWN',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.manualSyncCooldown.set(key, Date.now() + 60_000);
    const task = this.runAccountSync(userId, accountId, recovery);
    this.accountSyncs.set(key, task);
    try {
      return await task;
    } finally {
      if (this.accountSyncs.get(key) === task) this.accountSyncs.delete(key);
    }
  }

  private async runAccountSync(
    userId: string,
    accountId: string,
    recovery: boolean,
  ): Promise<ZaloInboxSyncResult> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: {
        id: true,
        connectionId: true,
        status: true,
        timelineCursorUser: true,
        timelineCursorGroup: true,
        timelineExhaustedUser: true,
        timelineExhaustedGroup: true,
        lastSyncedAt: true,
      },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }

    const syncedAt = new Date();
    const result: ZaloInboxSyncResult = {
      accountId: account.id,
      groupsSynced: 0,
      threadsDiscovered: 0,
      messagesSynced: 0,
      profilesRefreshed: 0,
      aliasesSynced: 0,
      syncedAt: syncedAt.toISOString(),
      directChatHistorySupported: true,
      failures: [],
    };

    // Current inbox first. `getAllGroups` is only a membership directory and
    // must never be used to decide which rows appear in the inbox.
    const recentThreadIds = new Set<string>();
    let recentInboxSynced = false;
    try {
      const recent = await this.connector.fetchRecentInbox(
        account.connectionId,
      );
      const kinds = await this.syncRecentInbox(
        account.id,
        account.connectionId,
        recent,
        syncedAt,
        result,
      );
      for (const threadId of kinds.keys()) recentThreadIds.add(threadId);
      result.threadsDiscovered = kinds.size;
      result.groupsSynced = [...kinds.values()].filter(
        (kind) => kind === 'GROUP',
      ).length;
      recentInboxSynced = kinds.size > 0;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(
        `Đồng bộ recent inbox (nick ${account.id}) thất bại: UPSTREAM_OR_PERSISTENCE_ERROR`,
        undefined,
      );
      result.failures.push({ threadId: 'recent-inbox', message });
    }

    // Historical backfill only after the current conversation list has been
    // stored. A null cursor paired with exhausted=true is the state produced
    // by the old timeout bug, not proof that history ended, so clear it.
    const timelineState: Record<
      'USER' | 'GROUP',
      { cursor: string | null; exhausted: boolean }
    > = {
      USER: {
        cursor: recovery ? null : account.timelineCursorUser,
        exhausted:
          !recovery &&
          account.timelineCursorUser !== null &&
          account.timelineExhaustedUser,
      },
      GROUP: {
        cursor: recovery ? null : account.timelineCursorGroup,
        exhausted:
          !recovery &&
          account.timelineCursorGroup !== null &&
          account.timelineExhaustedGroup,
      },
    };
    for (const threadType of ['USER', 'GROUP'] as const) {
      const state = timelineState[threadType];
      if (state.exhausted) continue;
      try {
        const outcome = await this.syncTimeline(
          account.id,
          account.connectionId,
          threadType,
          state.cursor,
          result,
          recentThreadIds,
          recovery ? 3 : TIMELINE_PAGES,
        );
        state.cursor = outcome.cursor;
        state.exhausted = outcome.exhausted;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown error';
        this.logger.error(
          `Đồng bộ timeline ${threadType} (nick ${account.id}) thất bại: UPSTREAM_OR_PERSISTENCE_ERROR`,
          undefined,
        );
        result.failures.push({ threadId: `timeline:${threadType}`, message });
      }
    }

    if (recovery) return result;

    await this.refreshGroupDirectoryMetadata(
      userId,
      account.id,
      account.connectionId,
      recentThreadIds,
      syncedAt,
      result,
    );

    // Aliases are private to the connected account and are what Zalo Desktop
    // shows in preference to the contact's public display name.
    try {
      const aliases = await this.connector.listAliases(account.connectionId);
      for (const alias of aliases) {
        if (!recentThreadIds.has(alias.threadId)) continue;
        const updated = await this.prisma.zaloConversation.updateMany({
          where: {
            accountId: account.id,
            threadId: alias.threadId,
            threadType: 'USER',
          },
          data: { displayName: alias.alias },
        });
        result.aliasesSynced += updated.count;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      result.failures.push({ threadId: 'aliases', message });
    }

    await this.backfillRecentGroups(
      account.id,
      account.connectionId,
      recentThreadIds,
      result,
    );

    result.profilesRefreshed = await this.refreshMissingProfiles(
      account.id,
      account.connectionId,
    );

    await this.prisma.zaloPersonalConnection.update({
      where: { id: account.id },
      data: {
        // The query layer uses this marker to hide legacy membership-only
        // groups. Do not advance it when the authoritative preload failed,
        // otherwise a transient Zalo error would temporarily hide the inbox.
        lastSyncedAt: recentInboxSynced ? syncedAt : account.lastSyncedAt,
        timelineCursorUser: timelineState.USER.cursor,
        timelineCursorGroup: timelineState.GROUP.cursor,
        timelineExhaustedUser: timelineState.USER.exhausted,
        timelineExhaustedGroup: timelineState.GROUP.exhausted,
      },
    });

    return result;
  }

  /**
   * Pull one older page for the newest group conversations on each sync.
   * USER history has no per-thread REST endpoint in Zalo Web and continues to
   * use the account-wide websocket timeline above.
   */
  private async backfillRecentGroups(
    accountId: string,
    connectionId: string,
    recentThreadIds: Set<string>,
    result: ZaloInboxSyncResult,
  ): Promise<void> {
    if (recentThreadIds.size === 0) return;
    const conversations = await this.prisma.zaloConversation.findMany({
      where: {
        accountId,
        threadType: 'GROUP',
        threadId: { in: [...recentThreadIds] },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: GROUP_HISTORY_THREADS_PER_SYNC,
      select: {
        id: true,
        threadId: true,
        messages: {
          orderBy: { sentAt: 'asc' },
          take: 1,
          select: { zaloMessageId: true },
        },
      },
    });

    for (const conversation of conversations) {
      try {
        let cursor: string | null =
          conversation.messages[0]?.zaloMessageId ?? null;
        let hasMore = true;
        let touched = false;
        let sawMessages = false;
        for (
          let pageIndex = 0;
          pageIndex < GROUP_HISTORY_PAGES_PER_SYNC && hasMore;
          pageIndex += 1
        ) {
          const page = await this.connector.fetchConversationHistory({
            connectionId,
            threadId: conversation.threadId,
            threadType: 'GROUP',
            beforeMessageId: cursor,
            limit: GROUP_HISTORY_PAGE_SIZE,
          });
          sawMessages = sawMessages || page.messages.length > 0;
          for (const message of [...page.messages].sort(
            (left, right) => left.sentAt.getTime() - right.sentAt.getTime(),
          )) {
            const written = await this.persistMessage(
              conversation.id,
              message,
              { countUnread: false },
            );
            if (written) result.messagesSynced += 1;
            touched = touched || written;
          }
          const next = page.nextCursor;
          const advancesBackward =
            Boolean(next) &&
            next !== cursor &&
            (cursor === null || compareMessageIds(next!, cursor) < 0);
          hasMore = page.hasMore && advancesBackward;
          cursor = next;
        }
        if (touched || sawMessages) {
          await this.prisma.zaloConversation.update({
            where: { id: conversation.id },
            data: { historySyncedAt: new Date() },
          });
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown error';
        result.failures.push({
          threadId: `history:${conversation.threadId}`,
          message,
        });
      }
    }
  }

  /** Explicit deeper backfill when the UI opens one conversation. */
  async backfillConversation(
    userId: string,
    conversationId: string,
  ): Promise<{
    messagesSynced: number;
    hasMore: boolean;
    nextCursor: string | null;
  }> {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        id: true,
        threadId: true,
        threadType: true,
        account: { select: { connectionId: true, status: true } },
        messages: {
          orderBy: { sentAt: 'asc' },
          take: 1,
          select: { zaloMessageId: true },
        },
      },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    }
    if (
      !isZaloStatusUsable(conversation.account.status) ||
      !conversation.account.connectionId
    ) {
      throw new ServiceUnavailableException('Nick Zalo chưa kết nối.');
    }
    let cursor: string | null =
      this.conversationBackfillCursors.get(conversation.id) ??
      conversation.messages[0]?.zaloMessageId ??
      null;
    let hasMore = true;
    let messagesSynced = 0;
    for (
      let pageIndex = 0;
      pageIndex < CONVERSATION_HISTORY_PAGES_ON_DEMAND && hasMore;
      pageIndex += 1
    ) {
      const page = await this.connector.fetchConversationHistory({
        connectionId: conversation.account.connectionId,
        threadId: conversation.threadId,
        threadType: conversation.threadType,
        beforeMessageId: cursor,
        limit: GROUP_HISTORY_PAGE_SIZE,
      });
      for (const message of [...page.messages].sort(
        (left, right) => left.sentAt.getTime() - right.sentAt.getTime(),
      )) {
        if (
          await this.persistMessage(conversation.id, message, {
            countUnread: false,
          })
        ) {
          messagesSynced += 1;
        }
      }
      const next = page.nextCursor;
      const advancesBackward =
        Boolean(next) &&
        next !== cursor &&
        (cursor === null || compareMessageIds(next!, cursor) < 0);
      if (page.hasMore && !advancesBackward) {
        // The websocket cache occasionally ignores its requested cursor and
        // answers with a newer page. Keep the last valid cursor for a later
        // retry; accepting this page would loop history forward indefinitely.
        hasMore = true;
        break;
      }
      hasMore = page.hasMore && advancesBackward;
      cursor = next;
    }
    if (hasMore && cursor) {
      this.conversationBackfillCursors.set(conversation.id, cursor);
    } else {
      this.conversationBackfillCursors.delete(conversation.id);
    }
    await this.prisma.zaloConversation.update({
      where: { id: conversation.id },
      data: { historySyncedAt: new Date() },
    });
    return { messagesSynced, hasMore, nextCursor: cursor };
  }

  /** Stores the current registry before any older-history pagination. */
  private async syncRecentInbox(
    accountId: string,
    connectionId: string,
    recent: ZaloPersonalRecentInbox,
    syncedAt: Date,
    result: ZaloInboxSyncResult,
  ): Promise<Map<string, ZaloThreadKind>> {
    const kinds = new Map<string, ZaloThreadKind>();
    const conversationIds = new Map<string, string>();
    const threads = [...recent.threads].sort((left, right) =>
      compareMessageIds(left.lastMessageId, right.lastMessageId),
    );

    for (let index = 0; index < threads.length; index += 1) {
      const thread = threads[index];
      // Preserve the current-inbox order for rows whose message payload is no
      // longer in the preload window. Real messages subsequently replace this
      // fallback ordering through lastMessageAt.
      // Keep every row at-or-after the account sync marker so the read side
      // can distinguish this current registry from legacy membership-only
      // group rows without deleting data or adding a schema column.
      const updatedAt = new Date(syncedAt.getTime() + index);
      const conversation = await this.prisma.zaloConversation.upsert({
        where: {
          accountId_threadId: { accountId, threadId: thread.threadId },
        },
        create: {
          accountId,
          threadId: thread.threadId,
          threadType: thread.threadType,
          updatedAt,
        },
        update: { threadType: thread.threadType, updatedAt },
        select: { id: true },
      });
      kinds.set(thread.threadId, thread.threadType);
      conversationIds.set(thread.threadId, conversation.id);
    }

    // Oldest first makes the summary update deterministic when Zalo returns
    // several recent payloads for the same thread.
    const messages = [...recent.messages].sort(
      (left, right) => left.sentAt.getTime() - right.sentAt.getTime(),
    );
    for (const message of messages) {
      let conversationId = conversationIds.get(message.threadId);
      if (!conversationId) {
        conversationId = await this.resolveConversation(accountId, message);
        conversationIds.set(message.threadId, conversationId);
      }
      kinds.set(message.threadId, message.threadType);
      const written = await this.persistMessage(conversationId, message, {
        countUnread: false,
      });
      if (written) result.messagesSynced += 1;
    }

    return kinds;
  }

  /** Syncs every connected nick the user owns, skipping the offline ones. */
  async syncAccounts(
    userId: string,
    accountId?: string,
  ): Promise<{ results: ZaloInboxSyncResult[]; skipped: string[] }> {
    if (accountId) {
      return {
        results: [await this.syncAccount(userId, accountId)],
        skipped: [],
      };
    }

    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      where: { userId },
      select: { id: true, status: true },
    });

    const usable = accounts.filter((account) =>
      isZaloStatusUsable(account.status),
    );
    const skipped = accounts
      .filter((account) => !isZaloStatusUsable(account.status))
      .map((account) => account.id);

    const results: ZaloInboxSyncResult[] = [];
    const SYNC_CONCURRENCY = 3;
    for (let i = 0; i < usable.length; i += SYNC_CONCURRENCY) {
      const batch = usable.slice(i, i + SYNC_CONCURRENCY);
      const settled = await Promise.all(
        batch.map(async (account) => {
          try {
            return await this.syncAccount(userId, account.id);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : 'Đồng bộ nick thất bại.';
            this.logger.warn(
              `Manual sync skipped/failed for nick ${account.id}: ${message}`,
            );
            return {
              accountId: account.id,
              groupsSynced: 0,
              threadsDiscovered: 0,
              messagesSynced: 0,
              profilesRefreshed: 0,
              aliasesSynced: 0,
              syncedAt: new Date().toISOString(),
              directChatHistorySupported: true as const,
              failures: [{ threadId: 'account-sync', message }],
            };
          }
        }),
      );
      results.push(...settled);
    }
    return { results, skipped };
  }

  /**
   * Pages back through the account-wide timeline for one thread kind, up to
   * `HISTORY_WINDOW_DAYS` deep.
   *
   * This is what makes the inbox resemble the Zalo app: the websocket sync
   * channel returns old messages for 1-1 chats as well as groups, which the
   * REST surface cannot do at all. Threads appear as a side effect — a
   * message names its thread, so `resolveConversation` creates it.
   *
   * Resumes from `startCursor` (the oldest message id the previous call
   * reached) instead of always restarting at the newest message —
   * `syncAccount` persists the returned cursor so the NEXT call picks up
   * further back, and keeps doing so across calls until either the 30-day
   * window or Zalo's own history runs out, whichever comes first.
   */
  private async syncTimeline(
    accountId: string,
    connectionId: string,
    threadType: ZaloThreadKind,
    startCursor: string | null,
    result: ZaloInboxSyncResult,
    knownThreadIds: Set<string>,
    maxPages = TIMELINE_PAGES,
  ): Promise<{ cursor: string | null; exhausted: boolean }> {
    // One lookup per thread per run instead of per message: a page spans many
    // threads and `resolveConversation` would otherwise re-query each time.
    const conversationIds = new Map<string, string>();
    let cursor: string | null = startCursor;
    const exhausted = false;
    const cutoff = new Date(
      Date.now() - HISTORY_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    );

    for (let page = 0; page < maxPages; page += 1) {
      const messages = await this.connector.fetchOldMessages(
        connectionId,
        threadType,
        cursor,
      );
      if (messages.length === 0) {
        // zca-js's 510/511 channel is a cache queue, not an authoritative
        // end-of-history signal. It can answer empty immediately after login
        // or time out before the socket cipher is ready. Never persist that as
        // `exhausted`, which was the root cause of permanent zero-message sync.
        break;
      }

      for (const message of messages) {
        let conversationId = conversationIds.get(message.threadId);
        if (!conversationId) {
          conversationId = await this.resolveConversation(accountId, {
            connectionId,
            threadId: message.threadId,
            threadType: message.threadType,
            senderName: message.isSelf ? null : message.senderName,
          });
          conversationIds.set(message.threadId, conversationId);
        }
        knownThreadIds.add(message.threadId);
        const written = await this.persistMessage(conversationId, message, {
          countUnread: false,
        });
        if (written) result.messagesSynced += 1;
      }

      const oldest = messages.reduce((candidate, message) =>
        compareMessageIds(message.messageId, candidate.messageId) < 0
          ? message
          : candidate,
      );
      // The websocket surface is a cache queue and has no authoritative
      // hasMore flag. A repeated/non-advancing page only stops this run; it
      // must not permanently mark history exhausted.
      if (
        oldest.messageId === cursor ||
        (cursor !== null && compareMessageIds(oldest.messageId, cursor) >= 0)
      ) {
        break;
      }
      cursor = oldest.messageId;
      // Reached the edge of the 30-day backfill window — further history
      // exists on Zalo's side, but it is out of scope, so stop here the same
      // way running out of messages would.
      if (oldest.sentAt <= cutoff) {
        break;
      }
    }

    if (conversationIds.size > 0) {
      await this.prisma.zaloConversation.updateMany({
        where: { id: { in: [...conversationIds.values()] } },
        data: { historySyncedAt: new Date() },
      });
    }
    result.threadsDiscovered = knownThreadIds.size;
    return { cursor, exhausted };
  }

  /**
   * Refreshes a current inbox group's name and avatar.
   *
   * This used to also pull the group's history through `api/group/history`,
   * but Zalo has retired that REST endpoint (every call now 404s) — and it
   * was already redundant: the websocket timeline walk above (`syncTimeline`
   * with `threadType: 'GROUP'`) pulls group history the same way it pulls
   * 1-1 history, over the live session instead of a dead REST route.
   */
  private async refreshGroupMetadata(
    accountId: string,
    group: ZaloPersonalGroupSummary,
    syncedAt: Date,
  ): Promise<void> {
    await this.prisma.zaloConversation.updateMany({
      where: { accountId, threadId: group.threadId, threadType: 'GROUP' },
      data: {
        ...(group.displayName ? { displayName: group.displayName } : {}),
        avatarUrl: group.avatarUrl,
        groupMemberCount: group.memberCount,
        groupMetadataSyncedAt: syncedAt,
      },
    });
  }

  private async refreshGroupDirectoryMetadata(
    ownerId: string,
    accountId: string,
    connectionId: string,
    recentThreadIds: Set<string>,
    syncedAt: Date,
    result: ZaloInboxSyncResult,
  ): Promise<void> {
    const staleGroups = await this.prisma.zaloConversation.findMany({
      where: {
        accountId,
        threadType: 'GROUP',
        AND: [
          {
            OR: [
              { threadId: { in: [...recentThreadIds] } },
              { messages: { some: {} } },
            ],
          },
          {
            OR: [
              { groupMetadataSyncedAt: null },
              {
                groupMetadataSyncedAt: {
                  lte: new Date(syncedAt.getTime() - GROUP_METADATA_TTL_MS),
                },
              },
            ],
          },
        ],
      },
      select: { threadId: true },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
    });
    if (!staleGroups.length) return;

    const targets = new Set(staleGroups.map((group) => group.threadId));
    const groups = await this.connector.listGroups(connectionId, [...targets]);
    for (const group of groups) {
      // Membership alone never creates or exposes an Inbox conversation.
      if (!targets.has(group.threadId)) continue;
      try {
        await this.refreshGroupMetadata(accountId, group, syncedAt);
        if (group.members)
          this.groupMembers?.remember(
            ownerId,
            accountId,
            group.threadId,
            group.members,
            group.memberCount,
          );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown error';
        this.logger.error(
          `Đồng bộ nhóm ${group.threadId} (nick ${accountId}) thất bại: UPSTREAM_OR_PERSISTENCE_ERROR`,
          undefined,
        );
        result.failures.push({ threadId: group.threadId, message });
      }
    }
  }

  /**
   * Fills in names and avatars for threads the listener created before any
   * profile lookup succeeded, so a sync also repairs "Người dùng Zalo" rows.
   */
  private async refreshMissingProfiles(
    accountId: string,
    connectionId: string,
  ): Promise<number> {
    const threads = await this.prisma.zaloConversation.findMany({
      where: { accountId, displayName: null },
      select: { id: true, threadId: true, threadType: true },
      take: PROFILE_REFRESH_LIMIT,
    });

    let refreshed = 0;
    for (const thread of threads) {
      const profile = await this.connector.fetchThreadProfile({
        connectionId,
        threadId: thread.threadId,
        threadType: thread.threadType,
      });
      if (!profile?.displayName) continue;
      await this.prisma.zaloConversation.update({
        where: { id: thread.id },
        data: {
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
        },
      });
      refreshed += 1;
    }
    return refreshed;
  }

  /**
   * Stores one message and advances the chat-list summary. Returns false when
   * the message was already there — the listener redelivers after a socket
   * reconnect, our own sends are echoed back, and a re-sync re-reads history
   * we already hold.
   */
  private async persistMessage(
    conversationId: string,
    event: ZaloPersonalIncomingMessage,
    options: { countUnread: boolean },
  ): Promise<boolean> {
    // `old_messages` replays a `chat.undo` ("thu hồi") as an ordinary message
    // — the live listener splits those into `undo` events, history replay
    // does not. Flagged, not deleted: the thread still shows that something
    // was sent and recalled, same as Zalo itself does.
    const undoTarget = undoTargetOf(event);
    if (undoTarget) {
      await this.prisma.zaloMessage.updateMany({
        where: { conversationId, zaloMessageId: undoTarget, undoneAt: null },
        data: { undoneAt: event.sentAt },
      });
      return false;
    }

    // `chat.delete` ("xóa") has no dedicated zca-js event at all — it only
    // special-cases `deleteMsg` payloads as `undo` — so it always arrives
    // here as a plain message, live or replayed. Gated on `messageType`
    // alone (not on whether a target was found): this envelope must never
    // become a visible bubble, even if Zalo's own id fields turn out not to
    // match anything we stored. Unlike a recall this one leaves no trace in
    // Zalo's own client (not even a placeholder), so `deletedAt` hides the
    // target from every read query — the row and its content stay in the
    // database, nothing is physically removed.
    if (event.messageType === 'chat.delete') {
      const target = deleteTargetOf(event);
      if (target) {
        await this.prisma.zaloMessage.updateMany({
          where: {
            conversationId,
            deletedAt: null,
            OR: [
              ...(target.byGlobalId
                ? [{ zaloMessageId: target.byGlobalId }]
                : []),
              ...(target.byClientId
                ? [{ clientMessageId: target.byClientId }]
                : []),
            ],
          },
          data: { deletedAt: event.sentAt },
        });
      }
      return false;
    }

    try {
      const data: Prisma.ZaloMessageUncheckedCreateInput = {
        conversationId,
        zaloMessageId: event.messageId,
        senderId: event.senderId,
        senderName: event.senderName,
        isFromSelf: event.isSelf,
        messageType: event.messageType,
        clientMessageId: event.clientMessageId,
        body: event.body,
        attachment: toJsonValue(event.attachment),
        quoteData: toJsonValue(event.quoteData),
        quotedMessage: toJsonValue(event.quotedMessage),
        mentions: toJsonValue(event.mentions),
        inboxReceivedAt:
          options.countUnread && !event.isSelf ? new Date() : null,
        sentAt: event.sentAt,
      };
      if (this.state && options.countUnread && !event.isSelf)
        await this.state.persistLiveMessage(event.userId, data);
      else await this.prisma.zaloMessage.create({ data });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      await this.upgradeAttachment(conversationId, event);
      // Repair a summary if the first insert succeeded but its subsequent
      // summary write failed. Replays must never increment unread again.
      await this.applyMessageToSummary(conversationId, event, {
        countUnread: false,
        strictlyNewer: true,
      });
      return false;
    }

    await this.applyMessageToSummary(conversationId, event, options);
    return true;
  }

  /**
   * Replaces the placeholder we stored for a file we sent with Zalo's own
   * payload once the listener echoes it back.
   *
   * Our local row only knows the filename — Zalo assigns the CDN `href` and
   * `thumb`, which is what the inbox needs to actually show the image. Guarded
   * to rows whose attachment is still a placeholder so a plain redelivery of
   * an already-complete message changes nothing.
   */
  private async upgradeAttachment(
    conversationId: string,
    event: ZaloPersonalIncomingMessage,
  ): Promise<void> {
    if (event.quoteData) {
      await this.prisma.zaloMessage.updateMany({
        where: {
          conversationId,
          zaloMessageId: event.messageId,
          quoteData: { equals: Prisma.DbNull },
        },
        data: {
          quoteData: toJsonValue(event.quoteData),
          quotedMessage: toJsonValue(event.quotedMessage),
          ...(event.clientMessageId
            ? { clientMessageId: event.clientMessageId }
            : {}),
          ...(event.senderId ? { senderId: event.senderId } : {}),
          ...(event.senderName ? { senderName: event.senderName } : {}),
        },
      });
    }
    if (
      event.messageType === 'chat.sticker' &&
      event.attachment &&
      typeof event.attachment === 'object'
    ) {
      await this.prisma.zaloMessage.updateMany({
        where: { conversationId, zaloMessageId: event.messageId },
        data: {
          attachment: toJsonValue(event.attachment),
          messageType: 'chat.sticker',
        },
      });
      return;
    }
    if (!isRemoteAttachment(event.attachment)) return;
    await this.prisma.zaloMessage.updateMany({
      where: {
        conversationId,
        zaloMessageId: event.messageId,
        attachment: { path: '$.pendingUpload', equals: true },
      },
      data: {
        attachment: toJsonValue(event.attachment),
        messageType: event.messageType,
      },
    });
  }

  /**
   * Sends a voice note into one of the user's own conversations and records
   * it locally. The connector throws unless Zalo returned a message id, so a
   * resolved call is a confirmed send.
   */
  async sendVoice(
    userId: string,
    conversationId: string,
    attachment: ZaloPersonalOutgoingAttachment,
    durationMs: number | null,
  ): Promise<{ messageId: string; voiceUrl: string }> {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        id: true,
        accountId: true,
        threadId: true,
        threadType: true,
        account: { select: { connectionId: true, status: true } },
      },
    });
    if (!conversation)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    const { account } = conversation;
    if (!isZaloStatusUsable(account.status) || !account.connectionId)
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );

    const result = await this.connector.sendVoice({
      connectionId: account.connectionId,
      threadId: conversation.threadId,
      threadType: conversation.threadType,
      attachment,
    });

    const sentAt = new Date();
    try {
      await this.prisma.zaloMessage.create({
        data: {
          conversationId,
          zaloMessageId: result.messageId,
          isFromSelf: true,
          messageType: 'chat.voice',
          body: null,
          attachment: {
            href: result.voiceUrl,
            contentType: attachment.contentType,
            fileSize: attachment.buffer.byteLength,
            durationMs,
          },
          sentAt,
        },
      });
    } catch (error) {
      // The listener's echo of this very message won the race.
      if (!isUniqueViolation(error)) throw error;
      return result;
    }

    await this.applyMessageToSummary(
      conversationId,
      { body: null, messageType: 'chat.voice', isSelf: true, sentAt },
      { countUnread: true },
    );
    const eventData = {
      accountId: conversation.accountId,
      conversationId,
      threadId: conversation.threadId,
      threadType: conversation.threadType,
      messageId: result.messageId,
      sentAt: sentAt.toISOString(),
      direction: 'out' as const,
    };
    this.events.emit(userId, 'message:new', eventData);
    this.events.emit(userId, 'conversation:update', eventData);
    return result;
  }

  /**
   * Sends a reply — text, a file, or both — as one of the user's nicks and
   * records it locally.
   */
  async sendMessage(
    userId: string,
    accountId: string,
    threadId: string,
    text: string,
    attachment?: ZaloPersonalOutgoingAttachment,
    quote?: import('zca-js').SendMessageQuote,
    mentions?: import('../zalo-personal/zalo-personal.connector').ZaloPersonalMention[],
    styles?: import('zca-js').Style[],
    expectedThreadType?: ZaloThreadKind,
  ): Promise<{ messageId: string | null }> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, connectionId: true, status: true },
    });
    if (!account)
      throw new NotFoundException({
        error: 'ZALO_ACCOUNT_UNAVAILABLE',
        message:
          I18nContext.current()?.t('zalo.nickNotFound') ??
          'Không tìm thấy nick Zalo.',
      });
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException({
        error: 'ZALO_SESSION_OFFLINE',
        message: 'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      });
    }

    const existing = await this.prisma.zaloConversation.findUnique({
      where: { accountId_threadId: { accountId: account.id, threadId } },
      select: { id: true, threadType: true },
    });
    if (
      expectedThreadType &&
      existing &&
      existing.threadType !== expectedThreadType
    )
      throw new ConflictException({
        error: 'ZALO_THREAD_TYPE_CONFLICT',
        message:
          'Stored Zalo conversation type conflicts with the requested destination.',
      });
    const threadType: ZaloThreadKind =
      expectedThreadType ?? existing?.threadType ?? 'USER';

    const result = await this.connector.sendMessage({
      connectionId: account.connectionId,
      threadId,
      threadType,
      text,
      attachment,
      ...(quote ? { quote } : {}),
      ...(mentions?.length ? { mentions } : {}),
      ...(styles?.length ? { styles } : {}),
    });

    // Without an id there is no idempotency key, so skip the local write and
    // let the listener's echo of this very message create the row instead.
    result.messageId = confirmedZaloMessageId(result.messageId);
    if (!result.messageId) return result;

    try {
      const conversationId =
        existing?.id ??
        (await this.resolveConversation(account.id, {
          threadId,
          threadType,
          connectionId: account.connectionId,
          senderName: null,
        }));

      const sentAt = new Date();
      const messageType = attachment ? 'chat.attachment' : 'webchat';
      try {
        await this.prisma.zaloMessage.create({
          data: {
            conversationId,
            zaloMessageId: result.messageId,
            isFromSelf: true,
            messageType,
            ...(quote ? { quotedMessage: toJsonValue(quote) } : {}),
            ...(mentions?.length ? { mentions: toJsonValue(mentions) } : {}),
            body: text || null,
            // Zalo assigns the CDN url only on its own copy of the message, so
            // this placeholder is what we can show until the echo lands and
            // `upgradeAttachment` swaps in the real payload.
            attachment: attachment
              ? {
                  pendingUpload: true,
                  title: attachment.filename,
                  contentType: attachment.contentType,
                  size: attachment.buffer.byteLength,
                }
              : undefined,
            sentAt,
          },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        return result;
      }

      await this.applyMessageToSummary(
        conversationId,
        {
          body: text || (attachment ? `[Tệp] ${attachment.filename}` : null),
          messageType,
          isSelf: true,
          sentAt,
        },
        { countUnread: true },
      );
      const eventData = {
        accountId: account.id,
        conversationId,
        threadId,
        threadType,
        messageId: result.messageId,
        sentAt: sentAt.toISOString(),
        direction: 'out' as const,
      };
      this.events.emit(userId, 'message:new', eventData);
      this.events.emit(userId, 'conversation:update', eventData);
      return result;
    } catch {
      throw new ZaloConfirmedSendPersistenceError(result.messageId);
    }
  }

  /**
   * Opens — or reuses — the 1-1 thread with a Zalo user so the nick can write
   * the first message. Being friends is never a precondition: Zalo itself
   * lets a nick message someone who hasn't accepted (or been sent) a friend
   * request, it just has no "create an empty chat" call, so the row is
   * created locally and the first send fills it in.
   */
  async openDirectConversation(
    userId: string,
    accountId: string,
    targetUserId: string,
    displayName?: string | null,
  ): Promise<{
    conversationId: string;
    threadId: string;
    displayName: string | null;
  }> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: {
        id: true,
        connectionId: true,
        status: true,
        externalUserId: true,
      },
    });
    if (!account)
      throw new NotFoundException({
        error: 'ZALO_ACCOUNT_UNAVAILABLE',
        message:
          I18nContext.current()?.t('zalo.nickNotFound') ??
          'Không tìm thấy nick Zalo.',
      });
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException({
        error: 'ZALO_SESSION_OFFLINE',
        message: 'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      });
    }
    if (account.externalUserId === targetUserId) {
      throw new BadRequestException({
        error: 'ZALO_SELF_THREAD',
        message: 'Không thể mở hội thoại với chính nick này.',
      });
    }

    const existing = await this.prisma.zaloConversation.findUnique({
      where: {
        accountId_threadId: { accountId: account.id, threadId: targetUserId },
      },
      select: {
        id: true,
        threadType: true,
        displayName: true,
        avatarUrl: true,
      },
    });
    if (existing && existing.threadType !== 'USER') {
      throw new ConflictException({
        error: 'ZALO_THREAD_TYPE_CONFLICT',
        message: 'Hội thoại đã lưu của luồng này là nhóm, không phải chat 1-1.',
      });
    }

    // Best effort, exactly as when a message arrives from someone new: a
    // stranger's profile is readable, but a flaky lookup must not stand
    // between the user and the chat they asked to open.
    const profile = await this.connector.fetchThreadProfile({
      connectionId: account.connectionId,
      threadId: targetUserId,
      threadType: 'USER',
    });
    const peerName = profile?.displayName ?? displayName?.trim() ?? null;

    const conversation = await this.prisma.zaloConversation.upsert({
      where: {
        accountId_threadId: { accountId: account.id, threadId: targetUserId },
      },
      create: {
        accountId: account.id,
        threadId: targetUserId,
        threadType: 'USER',
        displayName: peerName,
        avatarUrl: profile?.avatarUrl ?? null,
      },
      // Touch the row even when nothing else changed: `listConversations`
      // hides conversations untouched since the account's last sync marker,
      // and a thread the user just opened has to be in that list.
      update: {
        updatedAt: new Date(),
        ...(peerName && !existing?.displayName
          ? { displayName: peerName }
          : {}),
        ...(profile?.avatarUrl && !existing?.avatarUrl
          ? { avatarUrl: profile.avatarUrl }
          : {}),
      },
      select: { id: true, displayName: true },
    });

    this.events.emit(userId, 'conversation:update', {
      accountId: account.id,
      conversationId: conversation.id,
      threadId: targetUserId,
      threadType: 'USER' as const,
    });
    return {
      conversationId: conversation.id,
      threadId: targetUserId,
      displayName: conversation.displayName,
    };
  }

  async ensureDirectConversation(
    accountId: string,
    threadId: string,
    displayName: string | null,
  ): Promise<void> {
    await this.prisma.zaloConversation.upsert({
      where: { accountId_threadId: { accountId, threadId } },
      create: { accountId, threadId, threadType: 'USER', displayName },
      update: {},
      select: { id: true },
    });
  }

  /**
   * Adds someone to a group thread by phone number — Zalo's own group-member
   * API needs a user id, not a phone, so this looks the contact up first.
   */
  async addGroupMember(
    userId: string,
    conversationId: string,
    phoneNumber: string,
  ): Promise<{ addedUserId: string; displayName: string | null }> {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        threadId: true,
        threadType: true,
        account: { select: { connectionId: true, status: true } },
      },
    });
    if (!conversation)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFoundShort'),
      );
    if (conversation.threadType !== 'GROUP') {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.canOnlyAddToGroup'),
      );
    }
    const { account } = conversation;
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }

    const contact = await this.connector.findContactByPhone(
      account.connectionId,
      phoneNumber,
    );
    if (!contact) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.zaloUserNotFoundByPhone'),
      );
    }

    const result = await this.connector.addGroupMembers(
      account.connectionId,
      conversation.threadId,
      [contact.userId],
    );
    if (result.failed.includes(contact.userId)) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.zaloRejectedAddMember'),
      );
    }
    return { addedUserId: contact.userId, displayName: contact.displayName };
  }

  /**
   * Looks up a Zalo user by phone number and reports this nick's current
   * relationship with them, so the UI can show "Bạn bè" / "Đã gửi lời mời"
   * instead of always offering "Kết bạn".
   */
  async searchContactByPhone(
    userId: string,
    accountId: string,
    phoneNumber: string,
  ): Promise<ZaloContactSearchResult> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, connectionId: true, status: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }

    const contact = await this.connector.findContactByPhone(
      account.connectionId,
      phoneNumber,
    );
    if (!contact) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.zaloUserNotFoundByPhone'),
      );
    }

    const status = await this.connector.getFriendRequestStatus(
      account.connectionId,
      contact.userId,
    );
    return {
      userId: contact.userId,
      displayName: contact.displayName,
      avatarUrl: contact.avatarUrl,
      isFriend: status?.isFriend ?? false,
      isRequested: status?.isRequested ?? false,
      isRequesting: status?.isRequesting ?? false,
    };
  }

  /** Sends a friend request ("kết bạn") to a user found via `searchContactByPhone`. */
  async sendFriendRequest(
    userId: string,
    accountId: string,
    targetUserId: string,
    message?: string,
  ): Promise<{ outcome: ZaloPersonalFriendRequestOutcome }> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true, connectionId: true, status: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    this.assertAccountConnected(account.status);
    if (!account.connectionId) {
      throw new ServiceUnavailableException(
        'Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.',
      );
    }

    const outcome = await this.connector.sendFriendRequest(
      account.connectionId,
      targetUserId,
      message?.trim() || DEFAULT_FRIEND_REQUEST_MESSAGE,
    );
    return { outcome };
  }

  /**
   * The conversation row for a thread, created on first sight with whatever
   * name and avatar the live session can tell us about the peer.
   */
  private async resolveConversation(
    accountId: string,
    event: {
      connectionId: string;
      threadId: string;
      threadType: ZaloThreadKind;
      senderName: string | null;
    },
  ): Promise<string> {
    const existing = await this.prisma.zaloConversation.findUnique({
      where: { accountId_threadId: { accountId, threadId: event.threadId } },
      select: { id: true },
    });
    if (existing) return existing.id;

    const profile = await this.connector.fetchThreadProfile({
      connectionId: event.connectionId,
      threadId: event.threadId,
      threadType: event.threadType,
    });

    const conversation = await this.prisma.zaloConversation.upsert({
      where: { accountId_threadId: { accountId, threadId: event.threadId } },
      create: {
        accountId,
        threadId: event.threadId,
        threadType: event.threadType as ZaloThreadType,
        // For a 1-1 thread the sender's own display name is the peer's name,
        // but only when the peer is the one who wrote.
        displayName:
          profile?.displayName ??
          (event.threadType === 'USER' ? event.senderName : null),
        avatarUrl: profile?.avatarUrl ?? null,
      },
      update: {},
      select: { id: true },
    });
    return conversation.id;
  }

  /**
   * Keeps the chat-list columns in step with a message that was just stored.
   * The summary only moves forward in time, so an out-of-order redelivery
   * cannot make an old message look like the latest one.
   */
  private async applyMessageToSummary(
    conversationId: string,
    event: {
      body: string | null;
      messageType: string | null;
      attachment?: unknown;
      isSelf: boolean;
      sentAt: Date;
    },
    options: { countUnread: boolean; strictlyNewer?: boolean },
  ): Promise<void> {
    await this.prisma.zaloConversation.updateMany({
      where: {
        id: conversationId,
        OR: [
          { lastMessageAt: null },
          {
            lastMessageAt: options.strictlyNewer
              ? { lt: event.sentAt }
              : { lte: event.sentAt },
          },
        ],
      },
      data: {
        lastMessage:
          event.body ?? labelFor(event.messageType, event.attachment),
        lastMessageFromSelf: event.isSelf,
        lastMessageAt: event.sentAt,
      },
    });

    if (!options.countUnread) return;

    await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: event.isSelf
        ? { unreadCount: 0 }
        : { unreadCount: { increment: 1 } },
    });
  }
}

function labelFor(
  messageType: string | null,
  attachment?: unknown,
): string | null {
  if (!messageType) return null;
  const call = callOf({ messageType, attachment });
  if (call) return call.missed ? '[Cuộc gọi nhỡ]' : '[Cuộc gọi]';
  return NON_TEXT_LABELS[messageType] ?? '[Tin nhắn]';
}

function toJsonValue(attachment: unknown): Prisma.InputJsonValue | undefined {
  return attachment === null || attachment === undefined
    ? undefined
    : (attachment as Prisma.InputJsonValue);
}

/**
 * True for a payload Zalo itself produced — i.e. one carrying a CDN url,
 * rather than the local placeholder we write for a file we just uploaded.
 */
/**
 * The id of the message a `chat.undo` record recalls, or null for anything
 * else. Zalo marks a recall by putting `deleteMsg` in the payload and naming
 * the target in `globalMsgId` — the record's own `msgId` is a different id.
 */
function undoTargetOf(event: ZaloPersonalIncomingMessage): string | null {
  const content = event.attachment;
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return null;
  }
  const candidate = content as { deleteMsg?: unknown; globalMsgId?: unknown };
  if (candidate.deleteMsg === undefined) return null;
  const target = candidate.globalMsgId;
  return typeof target === 'number' || typeof target === 'string'
    ? String(target)
    : null;
}

/** Candidate ids for the target of a `chat.delete` record, tried as an OR. */
interface DeleteTarget {
  byGlobalId: string | null;
  byClientId: string | null;
}

/**
 * The id(s) a `chat.delete` record's target can be matched by, or null when
 * the payload carries neither. zca-js has no event for this one at all (it
 * only special-cases `deleteMsg` payloads as `undo`), so it arrives as a
 * plain message whose `attachment` is an array of one entry —
 * `{ globalDelMsgId, clientDelMsgId, ... }` — Zalo's own client sends one
 * `chat.delete` record per message, never a batch, so only the first is read.
 *
 * Which field actually names the target (as opposed to this delete action's
 * own id) is not documented anywhere and isn't consistent in practice, so
 * both are returned and matched against their respective stored columns
 * (`zaloMessageId` / `clientMessageId`) with an OR — whichever one turns out
 * to be the real target still hides it; a field that happens to echo this
 * record's own id simply matches nothing and is harmless.
 */
function deleteTargetOf(
  event: ZaloPersonalIncomingMessage,
): DeleteTarget | null {
  const content = event.attachment;
  if (!Array.isArray(content)) return null;
  const first = content[0] as
    { globalDelMsgId?: unknown; clientDelMsgId?: unknown } | undefined;
  if (!first) return null;

  const byGlobalId =
    typeof first.globalDelMsgId === 'number' ||
    typeof first.globalDelMsgId === 'string'
      ? String(first.globalDelMsgId)
      : null;
  const byClientId =
    typeof first.clientDelMsgId === 'number' ||
    typeof first.clientDelMsgId === 'string'
      ? String(first.clientDelMsgId)
      : null;

  return byGlobalId || byClientId ? { byGlobalId, byClientId } : null;
}

function isRemoteAttachment(attachment: unknown): boolean {
  if (!attachment || typeof attachment !== 'object') return false;
  const candidate = attachment as { href?: unknown; thumb?: unknown };
  return (
    typeof candidate.href === 'string' || typeof candidate.thumb === 'string'
  );
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/** Compare decimal Zalo ids without rounding them through Number. */
function compareMessageIds(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (!left) return -1;
  if (!right) return 1;
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    if (left.length !== right.length) return left.length - right.length;
  }
  return left.localeCompare(right);
}
