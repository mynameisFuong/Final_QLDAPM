import { Injectable, NotFoundException } from '@nestjs/common';
import { Message, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { MessageAttachmentRecord } from './message-attachment';
import { I18nContext } from 'nestjs-i18n';

/**
 * How many of a thread's most recent messages travel with the conversation
 * by default — enough for the chat panel to open scrolled to the bottom
 * without pulling the whole history. Older messages load on demand via
 * `getOlderMessages` as the agent scrolls up.
 */
const MESSAGES_PER_PAGE = 20;

const CONVERSATION_INCLUDE = {
  customer: { include: { tags: { include: { tag: true } } } },
  page: {
    select: { id: true, pageId: true, pageName: true, avatarUrl: true },
  },
  // Newest-first so `take` actually caps to the most recent page of
  // messages; reversed back to chronological order in `mapConversation`.
  messages: {
    orderBy: { sentAt: 'desc' as const },
    take: MESSAGES_PER_PAGE,
  },
  _count: { select: { messages: true } },
} satisfies Prisma.ConversationInclude;

type ConversationWithRelations = Prisma.ConversationGetPayload<{
  include: typeof CONVERSATION_INCLUDE;
}>;

@Injectable()
export class InboxQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly access: CrmAccessService,
  ) {}

  /**
   * Pins or unpins a thread. `threadId` is our own conversation row id (the
   * `threadId` field the list returns), not Facebook's — a webhook-only
   * thread has no Facebook id at all.
   */
  async setPinned(userId: string, threadId: string, pinned: boolean) {
    const scope = await this.access.scope(userId);
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: threadId, pageId: { in: scope.pageIds } },
      select: { id: true },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.conversationNotFound'),
      );
    }

    const updated = await this.prisma.conversation.update({
      where: { id: threadId },
      data: { pinnedAt: pinned ? new Date() : null },
      select: { id: true, pinnedAt: true },
    });

    return {
      threadId: updated.id,
      pinnedAt: updated.pinnedAt?.toISOString() ?? null,
    };
  }

  /**
   * Persists "read" server-side — unlike the old client-only `readIds` state
   * the FB inbox UI used to fake this with (lost on every reload), this
   * mirrors `ZaloInboxQueryService.markRead` so the unified inbox's unread
   * badges behave the same for both sources. Also clears the notification
   * `upsertUnread` raised for this thread (dedupeKey = threadId) for the
   * user who just read it, so the bell doesn't keep flagging it.
   */
  async markRead(userId: string, threadId: string) {
    const scope = await this.access.scope(userId);
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: threadId, pageId: { in: scope.pageIds } },
      select: { id: true },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.conversationNotFound'),
      );
    }

    await this.prisma.conversation.update({
      where: { id: threadId },
      data: { unreadCount: 0 },
    });
    await this.notifications.markReadByDedupeKey(
      userId,
      'INBOX_MESSAGE',
      threadId,
    );
    return { threadId, unreadCount: 0 };
  }

  /**
   * Every synced conversation, each with its latest page of messages
   * embedded — read from our database, never Facebook, so opening /inbox is
   * instant and never rate-limited.
   */
  async listConversations(
    userId: string,
    options?: { onlyUnanswered?: boolean },
  ) {
    const scope = await this.access.scope(userId);
    const conversations = await this.prisma.conversation.findMany({
      where: {
        page: { isActive: true },
        pageId: { in: scope.pageIds },
        ...(options?.onlyUnanswered ? { lastMessageFromPage: false } : {}),
      },
      include: CONVERSATION_INCLUDE,
      // Pinned threads first, most recently pinned at the very top; the rest
      // stay in recency order underneath.
      orderBy: [{ pinnedAt: 'desc' }, { updatedAt: 'desc' }],
    });

    const pagesById = new Map<
      string,
      { id: string; name: string; pictureUrl: string | null }
    >();
    for (const conversation of conversations) {
      pagesById.set(conversation.page.pageId, {
        id: conversation.page.pageId,
        name: conversation.page.pageName,
        pictureUrl: conversation.page.avatarUrl,
      });
    }

    return {
      conversations: conversations.map((conversation) =>
        this.mapConversation(conversation),
      ),
      pages: Array.from(pagesById.values()),
    };
  }

  /**
   * One conversation by our own row id, in the same shape `listConversations`
   * returns — used by `InboxSyncService.refreshConversation` to hand the
   * frontend back just the thread it asked to refresh, instead of a full
   * inbox reload.
   */
  async getConversation(userId: string, threadId: string) {
    const scope = await this.access.scope(userId);
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: threadId, pageId: { in: scope.pageIds } },
      include: CONVERSATION_INCLUDE,
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.conversationNotFound'),
      );
    }
    return this.mapConversation(conversation);
  }

  /**
   * The next page of OLDER messages, for the chat panel's "scrolled to the
   * top, load more" — paged backward from `before` (a message's own
   * `createdTime`) instead of an offset, so a message arriving mid-scroll
   * (webhook, or another agent replying) can never shift the page boundary
   * and skip or repeat a row.
   */
  async getOlderMessages(
    userId: string,
    threadId: string,
    before: Date,
    limit = MESSAGES_PER_PAGE,
  ) {
    const scope = await this.access.scope(userId);
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: threadId, pageId: { in: scope.pageIds } },
      select: { id: true },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.conversationNotFound'),
      );
    }

    // One extra row tells us whether there is a further page, without a
    // separate COUNT query.
    const rows = await this.prisma.message.findMany({
      where: { conversationId: threadId, sentAt: { lt: before } },
      orderBy: { sentAt: 'desc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();

    return {
      messages: page.map((message) => this.mapMessage(message)),
      hasMore,
    };
  }

  private mapConversation(conversation: ConversationWithRelations) {
    return {
      id: conversation.fbConversationId,
      /// Our own row id. Always present, unlike `id` above, which is null
      /// for a thread only ever seen through the webhook — so this is what
      /// the UI keys on and what pin/tag calls address.
      threadId: conversation.id,
      updatedTime: conversation.updatedAt.toISOString(),
      link: conversation.link,
      /// Total messages in the thread — NOT how many travelled in `messages`
      /// below (always capped at MESSAGES_PER_PAGE). The UI diffs the two to
      /// know whether "load more" has anything left to fetch.
      messageCount: conversation._count.messages,
      unreadCount: conversation.unreadCount,
      pinnedAt: conversation.pinnedAt?.toISOString() ?? null,
      // True when a customer sent the last message and the Page hasn't
      // replied yet — lets the UI surface "unanswered" without re-reading
      // every message list itself.
      needsReply: !conversation.lastMessageFromPage,
      customer: {
        id: conversation.customer.fbUserId,
        // Our row id, needed to set tags on this customer.
        customerId: conversation.customer.id,
        name: conversation.customer.name,
        tags: conversation.customer.tags.map((link) => ({
          id: link.tag.id,
          name: link.tag.name,
          color: link.tag.color,
        })),
      },
      page: {
        id: conversation.page.pageId,
        // Our row id — tags are created against this, not the Facebook id.
        rowId: conversation.page.id,
        name: conversation.page.pageName,
        pictureUrl: conversation.page.avatarUrl,
      },
      // `messages` came back newest-first (see CONVERSATION_INCLUDE); the UI
      // renders top-to-bottom chronologically, so flip it back here.
      messages: [...conversation.messages]
        .reverse()
        .map((message) => this.mapMessage(message)),
    };
  }

  private mapMessage(message: Message) {
    return {
      id: message.fbMessageId,
      message: message.body,
      attachments:
        (message.attachments as MessageAttachmentRecord[] | null) ?? [],
      createdTime: message.sentAt.toISOString(),
      from: { id: message.senderFbId, name: message.senderName },
      isFromPage: message.isFromPage,
    };
  }
}
