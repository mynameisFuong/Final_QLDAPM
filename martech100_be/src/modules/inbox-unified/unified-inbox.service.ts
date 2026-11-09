import { Injectable } from '@nestjs/common';
import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';

export type UnifiedInboxSource = 'FACEBOOK' | 'ZALO';

export interface UnifiedConversation {
  id: string;
  source: UnifiedInboxSource;
  threadType: 'USER' | 'GROUP';
  accountLabel: string;
  accountAvatarUrl: string | null;
  contactName: string | null;
  avatarUrl: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  /** True when the other side wrote last and we have not replied yet. */
  needsReply: boolean;
  unreadCount: number;
  pinnedAt: string | null;
  messageCount: number;
  /**
   * The initial page of messages, straight from the source's own
   * `listConversations` mapper — intentionally NOT normalized into a
   * unified message shape, because Facebook and Zalo messages differ too
   * much (attachments, reactions, recall) to collapse without losing data.
   * The frontend renders this per `source`, and pages older messages via
   * that source's own existing `GET .../messages?before=...` endpoint.
   */
  messages: unknown[];
}

/**
 * Merges the Facebook and Zalo inboxes into one read-model for the `/inbox`
 * list. Deliberately NOT a schema-level merge — the two sources differ too
 * much (Facebook Pages are shared across the whole team, a Zalo nick belongs
 * to one user; Zalo alone has groups, reactions, recall). Every action past
 * "which conversations exist" (open a thread, send, pin, react, recall, add
 * a member) still goes straight to the matching source's own existing API —
 * this service only answers "what's the merged list," using `source` on
 * each row to say which API a detail/action call belongs to.
 */
@Injectable()
export class UnifiedInboxService {
  constructor(
    private readonly inboxQuery: InboxQueryService,
    private readonly zaloInboxQuery: ZaloInboxQueryService,
  ) {}

  async listConversations(
    userId: string,
    options: { onlyUnanswered?: boolean; source?: UnifiedInboxSource } = {},
  ): Promise<{ conversations: UnifiedConversation[] }> {
    const [facebook, zalo] = await Promise.all([
      options.source && options.source !== 'FACEBOOK'
        ? Promise.resolve({ conversations: [] })
        : this.inboxQuery.listConversations(userId, {
            onlyUnanswered: options.onlyUnanswered,
          }),
      options.source && options.source !== 'ZALO'
        ? Promise.resolve({ conversations: [] })
        : this.zaloInboxQuery.listConversations(userId, {
            onlyUnanswered: options.onlyUnanswered,
          }),
    ]);

    const merged = [
      ...facebook.conversations.map(mapFacebookConversation),
      ...zalo.conversations.map(mapZaloConversation),
    ];

    merged.sort((a, b) => {
      const aTime = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
      const bTime = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
      if (a.pinnedAt && b.pinnedAt) return bTime === aTime ? 0 : bTime - aTime;
      if (a.pinnedAt) return -1;
      if (b.pinnedAt) return 1;
      return bTime - aTime;
    });

    return { conversations: merged };
  }
}

// `InboxQueryService.listConversations` doesn't type its return value as an
// exported interface, so these map from `ReturnType` of the mapper instead
// of hand-duplicating the shape.
type FacebookConversation = Awaited<
  ReturnType<InboxQueryService['listConversations']>
>['conversations'][number];
type ZaloConversation = Awaited<
  ReturnType<ZaloInboxQueryService['listConversations']>
>['conversations'][number];

function mapFacebookConversation(
  conversation: FacebookConversation,
): UnifiedConversation {
  const lastMessage =
    conversation.messages[conversation.messages.length - 1] ?? null;
  return {
    id: conversation.threadId,
    source: 'FACEBOOK',
    threadType: 'USER',
    accountLabel: conversation.page.name,
    accountAvatarUrl: conversation.page.pictureUrl,
    contactName: conversation.customer.name,
    // Facebook's Send API does not expose a customer profile picture.
    avatarUrl: null,
    lastMessage: lastMessage?.message ?? null,
    lastMessageAt: conversation.updatedTime,
    needsReply: conversation.needsReply,
    unreadCount: conversation.unreadCount,
    pinnedAt: conversation.pinnedAt,
    messageCount: conversation.messageCount,
    messages: conversation.messages,
  };
}

function mapZaloConversation(
  conversation: ZaloConversation,
): UnifiedConversation {
  return {
    id: conversation.conversationId,
    source: 'ZALO',
    threadType: conversation.threadType,
    accountLabel: conversation.account.name ?? 'Zalo',
    accountAvatarUrl: conversation.account.avatarUrl,
    contactName: conversation.name,
    avatarUrl: conversation.avatarUrl,
    lastMessage: conversation.lastMessage,
    lastMessageAt: conversation.lastMessageAt,
    needsReply: conversation.needsReply,
    unreadCount: conversation.unreadCount,
    pinnedAt: conversation.pinnedAt,
    messageCount: conversation.messageCount,
    messages: conversation.messages,
  };
}
