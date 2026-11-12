import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { Prisma } from '@prisma/client';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { storedQuote } from './zalo-inbox-actions.service';
import {
  GroupMemberProfile,
  ZaloGroupMembersService,
} from '../zalo-personal/zalo-group-members.service';
import {
  identityKey,
  projectIdentity,
  ZaloCustomerIdentityResolver,
  ZaloCustomerIdentity,
} from '../zalo-personal/zalo-customer-identity.resolver';
import { I18nContext } from 'nestjs-i18n';

/**
 * How many of a thread's newest messages ride along with the conversation —
 * enough to open the chat panel scrolled to the bottom. Older ones load on
 * demand via `getOlderMessages`.
 */
const MESSAGES_PER_PAGE = 20;

/**
 * Default page size the HTTP controller applies when the client omits
 * `limit`. Internal callers that pass no `limit` at all skip pagination
 * entirely instead (see `listConversations` below).
 */
export const CONVERSATIONS_PAGE_SIZE = 30;

const MESSAGE_INCLUDE = {
  reactions: true,
  // Pins are only ever created by the nick's owner (see ZaloMessagePinsService),
  // so every pin on a message the caller can read is the caller's own.
  pins: { select: { pinnedAt: true }, take: 1 },
} satisfies Prisma.ZaloMessageInclude;

type MessageWithRelations = Prisma.ZaloMessageGetPayload<{
  include: typeof MESSAGE_INCLUDE;
}>;

const CONVERSATION_INCLUDE = {
  account: {
    select: {
      id: true,
      externalUserId: true,
      displayName: true,
      avatarUrl: true,
      status: true,
      lastSyncedAt: true,
    },
  },
  // Newest-first so `take` really caps to the most recent page; flipped back
  // to chronological order in `mapConversation`.
  messages: {
    where: { deletedAt: null, hiddenForSelfAt: null },
    orderBy: [{ sentAt: 'desc' as const }, { id: 'desc' as const }],
    take: MESSAGES_PER_PAGE,
    include: MESSAGE_INCLUDE,
  },
  tags: { include: { tag: true } },
  // Newest-first per member isn't meaningful (there's one row per member),
  // but a stable order keeps the "seen by" list from reshuffling on a poll.
  seenBy: { orderBy: { seenAt: 'desc' as const } },
  _count: {
    select: {
      messages: { where: { deletedAt: null, hiddenForSelfAt: null } },
    },
  },
} satisfies Prisma.ZaloConversationInclude;

type ConversationWithRelations = Prisma.ZaloConversationGetPayload<{
  include: typeof CONVERSATION_INCLUDE;
}>;

/**
 * Reads the Zalo inbox out of our own database. Every query is scoped
 * through `account.userId`: unlike Facebook Pages, a personal Zalo nick
 * belongs to the one user who scanned the QR.
 */
@Injectable()
export class ZaloInboxQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly identities: ZaloCustomerIdentityResolver = new ZaloCustomerIdentityResolver(
      prisma,
    ),
    private readonly groupMembers: ZaloGroupMembersService = new ZaloGroupMembersService(
      prisma,
    ),
    @Optional() private readonly state?: ZaloInboxStateService,
  ) {}

  async listConversations(
    userId: string,
    options?: {
      accountId?: string;
      onlyUnanswered?: boolean;
      unreadOnly?: boolean;
      tagIds?: string[];
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
      offset?: number;
    },
  ) {
    // Pagination is opt-in: internal callers (the unified Facebook+Zalo
    // inbox, the org-admin "view a member's inbox" tool) omit `limit` and
    // keep getting the full list, exactly as before. Only the Zalo inbox's
    // own HTTP controller passes `limit`, defaulting it to
    // `CONVERSATIONS_PAGE_SIZE`.
    const limit = options?.limit;
    const page = await this.prisma.zaloConversation.findMany({
      where: {
        // A nick the user has disconnected drops out of the inbox list too,
        // same as it already drops out of the integration card.
        account: { userId, status: { not: 'DISCONNECTED' } },
        ...(options?.accountId ? { accountId: options.accountId } : {}),
        ...(options?.onlyUnanswered ? { lastMessageFromSelf: false } : {}),
        ...(options?.tagIds?.length
          ? { tags: { some: { tagId: { in: options.tagIds } } } }
          : {}),
        ...(options?.dateFrom || options?.dateTo
          ? {
              lastMessageAt: {
                ...(options.dateFrom
                  ? { gte: new Date(options.dateFrom) }
                  : {}),
                ...(options.dateTo ? { lte: new Date(options.dateTo) } : {}),
              },
            }
          : {}),
      },
      include: CONVERSATION_INCLUDE,
      orderBy: [
        { pinnedAt: 'desc' },
        { lastMessageAt: 'desc' },
        { updatedAt: 'desc' },
      ],
      ...(typeof limit === 'number'
        ? {
            skip: options?.offset ?? 0,
            // One extra row answers "is there another page?" without a COUNT.
            take: limit + 1,
          }
        : {}),
    });
    const hasMore = typeof limit === 'number' && page.length > limit;
    const conversations =
      typeof limit === 'number' ? page.slice(0, limit) : page;

    const identities = await this.identities.batch(
      userId,
      conversations
        .filter((c) => c.threadType === 'USER')
        .map((c) => ({ accountId: c.accountId, userId: c.threadId })),
    );
    const senders = await this.groupMembers.resolveSenders(
      userId,
      conversations,
    );
    const result = {
      conversations: conversations
        // Before the current-inbox preload existed, sync created every group
        // membership as an empty conversation. Keep those rows intact, but do
        // not expose them as inbox threads. A real current or live thread is
        // touched at-or-after the latest successful account sync marker.
        .filter(
          (conversation) =>
            conversation.account.lastSyncedAt === null ||
            conversation.updatedAt >= conversation.account.lastSyncedAt,
        )
        .map((conversation) =>
          this.mapConversation(
            conversation,
            identities.get(
              identityKey(conversation.accountId, conversation.threadId),
            ),
            senders,
          ),
        ),
      hasMore,
    };
    if (this.state) {
      const rows = await this.state.decorateConversations(
        userId,
        result.conversations,
      );
      const messages = await this.state.decorateMessages(
        userId,
        rows.flatMap((row) => row.messages),
      );
      const states = new Map(
        messages.map((row) => [row.messageId, row.delivery]),
      );
      return {
        conversations: rows
          .map((row) => ({
            ...row,
            messages: row.messages.map((message) => ({
              ...message,
              delivery: states.get(message.messageId),
            })),
          }))
          // `unreadCount` on the DB row (filtered above, if it were) is a
          // stale legacy baseline — `decorateConversations` just replaced it
          // with the real, live-computed count, so unreadOnly can only be
          // applied correctly here, after decoration.
          .filter((row) => !options?.unreadOnly || row.unreadCount > 0)
          .sort((a, b) => (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? '')),
        hasMore,
      };
    }
    // No state service registered: `unreadCount` here is the plain DB
    // column, the closest available approximation of "unread" without it.
    return {
      ...result,
      conversations: options?.unreadOnly
        ? result.conversations.filter((c) => c.unreadCount > 0)
        : result.conversations,
    };
  }

  async getConversation(userId: string, conversationId: string) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: {
        id: conversationId,
        account: { userId, status: { not: 'DISCONNECTED' } },
      },
      include: CONVERSATION_INCLUDE,
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    }
    const identity = await this.identities.byConversation(
      userId,
      conversationId,
    );
    const senders = await this.groupMembers.resolveSenders(userId, [
      conversation,
    ]);
    const result = this.mapConversation(conversation, identity, senders);
    if (!this.state) return result;
    const [decorated] = await this.state.decorateConversations(userId, [
      result,
    ]);
    return {
      ...decorated,
      messages: await this.state.decorateMessages(userId, decorated.messages),
    };
  }

  /**
   * The next page of OLDER messages, paged backward from `before` (a
   * message's own `sentAt`) rather than by offset, so a message arriving
   * mid-scroll cannot shift the page boundary and skip or repeat a row.
   */
  async getOlderMessages(
    userId: string,
    conversationId: string,
    before: Date,
    limit = MESSAGES_PER_PAGE,
    beforeId?: string,
  ) {
    const conversation = await this.assertOwned(userId, conversationId);

    // One extra row answers "is there another page?" without a COUNT.
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversationId,
        ...(beforeId
          ? {
              OR: [
                { sentAt: { lt: before } },
                { sentAt: before, id: { lt: beforeId } },
              ],
            }
          : { sentAt: { lt: before } }),
        deletedAt: null,
        hiddenForSelfAt: null,
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: MESSAGE_INCLUDE,
    });

    const hasMore = rows.length > limit;
    const oldest = rows[Math.min(limit, rows.length) - 1];
    const senders = await this.groupMembers.resolveSenders(userId, [
      { ...conversation, messages: rows },
    ]);
    const result = {
      messages: rows
        .slice(0, limit)
        .reverse()
        .map((message) =>
          this.mapMessage(
            message,
            senders.get(this.senderKey(conversation, message.senderId)),
          ),
        ),
      hasMore,
      nextCursor:
        hasMore && oldest
          ? { before: oldest.sentAt.toISOString(), beforeId: oldest.id }
          : null,
    };
    return this.state
      ? {
          ...result,
          messages: await this.state.decorateMessages(userId, result.messages),
        }
      : result;
  }

  async setPinned(userId: string, conversationId: string, pinned: boolean) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        pinned,
        syncToZalo: false,
      });
    await this.assertOwned(userId, conversationId);
    const updated = await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: { pinnedAt: pinned ? new Date() : null },
      select: { id: true, pinnedAt: true },
    });
    return {
      conversationId: updated.id,
      pinnedAt: updated.pinnedAt?.toISOString() ?? null,
    };
  }

  async getMessageContext(
    userId: string,
    conversationId: string,
    messageId: string,
    limit = 20,
  ) {
    const conversation = await this.assertOwned(userId, conversationId);
    const target = await this.prisma.zaloMessage.findFirst({
      where: {
        id: messageId,
        conversationId,
        deletedAt: null,
        hiddenForSelfAt: null,
      },
      include: MESSAGE_INCLUDE,
    });
    if (!target)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotInConversation'),
      );
    const [before, after] = await Promise.all([
      this.prisma.zaloMessage.findMany({
        where: {
          conversationId,
          deletedAt: null,
          hiddenForSelfAt: null,
          OR: [
            { sentAt: { lt: target.sentAt } },
            { sentAt: target.sentAt, id: { lt: target.id } },
          ],
        },
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: MESSAGE_INCLUDE,
      }),
      this.prisma.zaloMessage.findMany({
        where: {
          conversationId,
          deletedAt: null,
          hiddenForSelfAt: null,
          OR: [
            { sentAt: { gt: target.sentAt } },
            { sentAt: target.sentAt, id: { gt: target.id } },
          ],
        },
        orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
        take: limit,
        include: MESSAGE_INCLUDE,
      }),
    ]);
    const rows = [...before.reverse(), target, ...after];
    const senders = await this.groupMembers.resolveSenders(userId, [
      { ...conversation, messages: rows },
    ]);
    const result = {
      conversationId,
      sourceAccountId: conversation.accountId,
      targetMessageId: messageId,
      messages: rows.map((message) =>
        this.mapMessage(
          message,
          senders.get(this.senderKey(conversation, message.senderId)),
        ),
      ),
    };
    return this.state
      ? {
          ...result,
          messages: await this.state.decorateMessages(userId, result.messages),
        }
      : result;
  }

  async markRead(userId: string, conversationId: string) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        unread: false,
        syncToZalo: false,
      });
    await this.assertOwned(userId, conversationId);
    await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: { unreadCount: 0 },
    });
    await this.notifications.markReadByDedupeKey(
      userId,
      'INBOX_MESSAGE',
      conversationId,
    );
    return { conversationId, unreadCount: 0 };
  }

  private async assertOwned(userId: string, conversationId: string) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        id: true,
        accountId: true,
        threadId: true,
        threadType: true,
        account: {
          select: { externalUserId: true, displayName: true, avatarUrl: true },
        },
      },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    }
    return conversation;
  }

  private mapConversation(
    conversation: ConversationWithRelations,
    identity?: ZaloCustomerIdentity,
    senders: Map<string, GroupMemberProfile> = new Map(),
  ) {
    identity ??= projectIdentity(
      conversation.accountId,
      conversation.threadId,
      null,
      conversation,
    );
    return {
      conversationId: conversation.id,
      threadId: conversation.threadId,
      threadType: conversation.threadType,
      name: identity?.profile.displayName ?? conversation.displayName,
      avatarUrl: identity.avatarUrl,
      avatarFallbackUrl: identity?.avatarFallbackUrl ?? null,
      sourceAccountId: conversation.accountId,
      identity,
      groupMetadata:
        conversation.threadType === 'GROUP'
          ? {
              groupId: conversation.threadId,
              name: identity.profile.displayName,
              avatarUrl: identity.avatarUrl,
              avatarFallbackUrl: identity.avatarFallbackUrl,
              memberCount: conversation.groupMemberCount,
              syncedAt:
                conversation.groupMetadataSyncedAt?.toISOString() ?? null,
              status: conversation.groupMetadataSyncedAt
                ? 'CACHED'
                : 'NOT_SYNCED',
            }
          : null,
      lastMessage: conversation.lastMessage,
      lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
      // True when the peer wrote last and this nick has not replied yet.
      needsReply: !conversation.lastMessageFromSelf,
      // The newest message of ours the peer has seen ("đã xem") — matches a
      // message's own `id` (Zalo's message id) below, not its row `messageId`.
      peerSeenMessageId: conversation.peerSeenMessageId,
      peerSeenAt: conversation.peerSeenAt?.toISOString() ?? null,
      // Group chats only — who has seen which message so far, one entry per
      // member who has ever sent a seen receipt.
      seenBy: conversation.seenBy.map((entry) => ({
        memberId: entry.memberId,
        name: entry.memberName,
        avatarUrl: entry.avatarUrl,
        seenMessageId: entry.seenMessageId,
        seenAt: entry.seenAt.toISOString(),
      })),
      unreadCount: conversation.unreadCount,
      pinnedAt: conversation.pinnedAt?.toISOString() ?? null,
      /// Null means this thread's history has never been pulled from Zalo.
      historySyncedAt: conversation.historySyncedAt?.toISOString() ?? null,
      /// Total messages stored for the thread — NOT how many travelled in
      /// `messages` below (capped at MESSAGES_PER_PAGE). The UI diffs the two
      /// to know whether "load more" has anything left.
      messageCount: conversation._count.messages,
      account: {
        accountId: conversation.account.id,
        name: conversation.account.displayName,
        avatarUrl: conversation.account.avatarUrl,
        // The full status (not just a connected/not-connected boolean) so
        // the FE can tell "reconnecting — hang on" apart from "disconnected
        // — needs a fresh QR scan" apart from "expired — the token is dead",
        // each of which needs its own message.
        status: conversation.account.status.toLowerCase() as Lowercase<
          typeof conversation.account.status
        >,
        // Whether the nick accepts work right now. `reconnecting` is usable:
        // requests wait the relogin out instead of failing, so the FE must
        // not render it as an error or block sending. See
        // `zalo-connection-status.ts`.
        usable: isZaloStatusUsable(conversation.account.status),
      },
      tags:
        identity?.tags ??
        conversation.tags.map((link) => ({
          id: link.tag.id,
          name: link.tag.name,
          color: link.tag.color,
        })),
      messages: [...conversation.messages]
        .reverse()
        .map((message) =>
          this.mapMessage(
            message,
            senders.get(this.senderKey(conversation, message.senderId)),
          ),
        ),
    };
  }

  private senderKey(
    conversation: { accountId: string; threadType: string; threadId: string },
    senderId: string | null,
  ) {
    return `${conversation.accountId}:${conversation.threadType}:${conversation.threadId}:${senderId}`;
  }

  /** Playback metadata for one voice note the caller's own nick can see. */
  async getVoice(userId: string, messageId: string) {
    const message = await this.prisma.zaloMessage.findFirst({
      where: {
        id: messageId,
        deletedAt: null,
        hiddenForSelfAt: null,
        conversation: { account: { userId } },
      },
      select: {
        id: true,
        conversationId: true,
        messageType: true,
        attachment: true,
        undoneAt: true,
        sentAt: true,
        conversation: { select: { accountId: true } },
      },
    });
    const voice = message && voiceOf(message);
    if (!message || !voice)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.voiceMessageNotFound'),
      );
    return {
      messageId: message.id,
      conversationId: message.conversationId,
      sourceAccountId: message.conversation.accountId,
      sentAt: message.sentAt.toISOString(),
      voice,
    };
  }

  private mapMessage(
    message: MessageWithRelations,
    profile?: GroupMemberProfile,
  ) {
    return {
      id: message.zaloMessageId,
      /// Our own row id — what the recall and reaction endpoints address.
      /// Zalo's id above is not unique across accounts, so it cannot be the
      /// handle.
      messageId: message.id,
      message: message.body,
      messageType: message.messageType,
      attachment: message.attachment,
      voice: voiceOf(message),
      call: callOf(message),
      quotedMessage: message.quotedMessage ?? null,
      mentions:
        (message.mentions as
          { pos: number; uid: string; len: number }[] | null) ?? [],
      canQuote: (() => {
        try {
          storedQuote(message);
          return true;
        } catch {
          return false;
        }
      })(),
      sentAt: message.sentAt.toISOString(),
      /// Non-null means the message was recalled; the UI shows a placeholder
      /// rather than the original body, which Zalo considers withdrawn.
      undoneAt: message.undoneAt?.toISOString() ?? null,
      senderId: message.senderId,
      senderName: profile?.displayName ?? message.senderName,
      senderAvatarUrl: profile?.avatarUrl ?? null,
      senderProfile: profile ?? null,
      from: {
        id: message.senderId,
        name: profile?.displayName ?? message.senderName,
        avatarUrl: profile?.avatarUrl ?? null,
      },
      isFromSelf: message.isFromSelf,
      pinned: message.pins.length > 0,
      pinnedAt: message.pins[0]?.pinnedAt.toISOString() ?? null,
      reactions: message.reactions.map((reaction) => ({
        icon: reaction.icon,
        senderId: reaction.senderId,
        senderName: reaction.senderName,
        isFromSelf: reaction.isFromSelf,
      })),
    };
  }
}

/**
 * Normalises a stored voice payload. Zalo's own copy keeps the audio under
 * `href`; anything we cannot read stays null rather than being guessed.
 */
export function voiceOf(message: {
  messageType: string | null;
  attachment: unknown;
  undoneAt: Date | null;
}): {
  url: string;
  contentType: string | null;
  fileSize: number | null;
  durationMs: number | null;
} | null {
  if (message.messageType !== 'chat.voice' || message.undoneAt) return null;
  const raw = message.attachment;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const content = raw as Record<string, unknown>;
  let params: Record<string, unknown> = {};
  if (typeof content.params === 'string') {
    try {
      const parsed: unknown = JSON.parse(content.params);
      if (parsed && typeof parsed === 'object')
        params = parsed as Record<string, unknown>;
    } catch {
      // Not JSON: keep the url, drop the metadata.
    }
  }
  const url = [content.href, content.voiceUrl, params.m4a, params.url].find(
    (value): value is string =>
      typeof value === 'string' && value.toLowerCase().startsWith('https://'),
  );
  if (!url) return null;
  const positive = (value: unknown) => {
    const number = Number(value);
    return value !== null && Number.isFinite(number) && number > 0
      ? number
      : null;
  };
  return {
    url,
    contentType:
      typeof content.contentType === 'string' ? content.contentType : null,
    fileSize: positive(content.fileSize) ?? positive(params.fileSize),
    // Only our own sends record a duration; Zalo's unit is not documented.
    durationMs: positive(content.durationMs),
  };
}

/**
 * Normalises a Zalo call event. `chat.recommended` is Zalo's generic card
 * envelope — reused for shared contacts, shared links and calls alike, told
 * apart only by `action` (e.g. `recommened.misscall`, Zalo's own spelling,
 * for a missed call) — so every other field, including `title`, is the same
 * literal placeholder ("sendBubbleMessage") regardless of what the card
 * actually is. Anything that is not a call stays null.
 */
export function callOf(message: {
  messageType: string | null;
  attachment: unknown;
}): {
  callId: string | null;
  durationSeconds: number;
  /** 0 = voice, 1 = video per Zalo's own `calltype` — unconfirmed beyond that. */
  calltype: number | null;
  isCaller: boolean;
  missed: boolean;
} | null {
  if (message.messageType !== 'chat.recommended') return null;
  const raw = message.attachment;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const content = raw as Record<string, unknown>;
  const action = typeof content.action === 'string' ? content.action : '';
  if (!/call/i.test(action)) return null;

  let params: Record<string, unknown> = {};
  if (typeof content.params === 'string') {
    try {
      const parsed: unknown = JSON.parse(content.params);
      if (parsed && typeof parsed === 'object')
        params = parsed as Record<string, unknown>;
    } catch {
      // Not JSON: keep the defaults below.
    }
  }
  const duration = Number(params.duration);
  const durationSeconds =
    Number.isFinite(duration) && duration > 0 ? duration : 0;
  const calltype = Number(params.calltype);
  const callId = params.callId;
  return {
    callId:
      typeof callId === 'string' || typeof callId === 'number'
        ? String(callId)
        : null,
    durationSeconds,
    calltype: Number.isFinite(calltype) ? calltype : null,
    isCaller: params.isCaller === 1 || params.isCaller === true,
    missed: /misscall/i.test(action) || durationSeconds === 0,
  };
}
