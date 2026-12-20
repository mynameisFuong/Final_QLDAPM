import { Injectable } from '@nestjs/common';
import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';

export type UnifiedInboxSource = 'FACEBOOK' | 'ZALO';

export interface UnifiedTag {
  id: string;
  name: string;
  color: string;
}

export interface UnifiedAccount {
  id: string;
  source: UnifiedInboxSource;
  label: string;
  avatarUrl: string | null;
  status: string;
}

export interface UnifiedConversation {
  id: string;
  source: UnifiedInboxSource;
  threadType: 'USER' | 'GROUP';
  accountId: string;
  accountLabel: string;
  accountAvatarUrl: string | null;
  accountStatus: string;
  contactName: string | null;
  avatarUrl: string | null;
  lastMessage: string | null;
  lastMessagePreview: string | null;
  lastMessageIsFromSelf: boolean;
  lastMessageAt: string | null;
  /** True when the other side wrote last and we have not replied yet. */
  needsReply: boolean;
  unreadCount: number;
  markedUnreadAt: string | null;
  pinnedAt: string | null;
  messageCount: number;
  tags: UnifiedTag[];
  /**
   * Empty by default on the list read-model to match Zalo's lazy-load behavior
   * and keep list payloads slim. Populated only when `includeMessages: true`.
   * The frontend opens a thread via that source's own detail/messages endpoint.
   */
  messages: unknown[];
}

export interface ListUnifiedConversationsOptions {
  onlyUnanswered?: boolean;
  unreadOnly?: boolean;
  source?: UnifiedInboxSource;
  accountId?: string;
  q?: string;
  tagIds?: string[];
  limit?: number;
  offset?: number;
  includeMessages?: boolean;
  orgId?: string;
}

export interface ListUnifiedConversationsResult {
  conversations: UnifiedConversation[];
  accounts: UnifiedAccount[];
  tags: UnifiedTag[];
  total: number;
  totalAll: number;
  unreadTotal: number;
  unansweredTotal: number;
  hasMore: boolean;
}

/**
 * Merges the Facebook and Zalo inboxes into one read-model for the unified
 * `/omnichannel` inbox list. Deliberately NOT a schema-level merge — the two
 * sources differ too much (Facebook Pages are shared across the whole team, a
 * Zalo nick belongs to one user; Zalo alone has groups, reactions, recall).
 * Every action past "which conversations exist" still goes straight to the
 * matching source's own existing API, using `source` on each row to route.
 */
@Injectable()
export class UnifiedInboxService {
  constructor(
    private readonly inboxQuery: InboxQueryService,
    private readonly zaloInboxQuery: ZaloInboxQueryService,
  ) {}

  async getHubSummary(
    userId: string,
    source?: UnifiedInboxSource,
    orgId?: string,
  ) {
    const empty = { messageCount: 0, customerCount: 0 };
    const [facebook, zalo] = await Promise.all([
      source === 'ZALO' ? empty : this.inboxQuery.getHubSummary(userId, orgId),
      source === 'FACEBOOK'
        ? empty
        : this.zaloInboxQuery.getHubSummary(userId, orgId),
    ]);
    return {
      messageCount: facebook.messageCount + zalo.messageCount,
      customerCount: facebook.customerCount + zalo.customerCount,
    };
  }

  async listConversations(
    userId: string,
    options: ListUnifiedConversationsOptions = {},
  ): Promise<ListUnifiedConversationsResult> {
    const includeMessages = Boolean(options.includeMessages);
    const offset = options.offset ?? 0;
    const hasLimit = typeof options.limit === 'number';
    const canUseSqlFastPath =
      hasLimit &&
      typeof this.inboxQuery.getUnifiedMeta === 'function' &&
      typeof this.zaloInboxQuery.getUnifiedMeta === 'function';

    if (canUseSqlFastPath) {
      return this.listConversationsFast(userId, options, includeMessages, offset);
    }

    const queryOptions = {
      ...(options.orgId !== undefined ? { orgId: options.orgId } : {}),
      onlyUnanswered: options.onlyUnanswered,
    };

    const [facebook, zalo] = await Promise.all([
      options.source && options.source !== 'FACEBOOK'
        ? Promise.resolve({ conversations: [] })
        : this.inboxQuery.listConversations(userId, {
            ...queryOptions,
            ...(includeMessages ? {} : { messagesLimit: 1 }),
          }),
      options.source && options.source !== 'ZALO'
        ? Promise.resolve({ conversations: [] })
        : this.zaloInboxQuery.listConversations(userId, {
            ...queryOptions,
            includeMessages,
          }),
    ]);

    const allMerged = [
      ...(facebook.conversations ?? []).map((conversation) =>
        mapFacebookConversation(conversation, includeMessages),
      ),
      ...(zalo.conversations ?? []).map((conversation) =>
        mapZaloConversation(conversation, includeMessages),
      ),
    ];

    allMerged.sort(compareUnifiedConversations);

    const accountsByKey = new Map<string, UnifiedAccount>();
    const tagsById = new Map<string, UnifiedTag>();
    for (const row of allMerged) {
      if (row.accountId) {
        const key = `${row.source}:${row.accountId}`;
        if (!accountsByKey.has(key)) {
          accountsByKey.set(key, {
            id: row.accountId,
            source: row.source,
            label: row.accountLabel,
            avatarUrl: row.accountAvatarUrl,
            status: row.accountStatus,
          });
        }
      }
      for (const tag of row.tags) {
        if (!tagsById.has(tag.id)) tagsById.set(tag.id, tag);
      }
    }

    const search = options.q?.trim().toLocaleLowerCase('vi') ?? '';
    const tagSet = options.tagIds?.length ? new Set(options.tagIds) : null;

    const filtered = allMerged.filter((row) => {
      if (options.unreadOnly && row.unreadCount <= 0) return false;
      if (options.accountId && row.accountId !== options.accountId)
        return false;
      if (tagSet && !row.tags.some((tag) => tagSet.has(tag.id))) return false;
      if (search) {
        const haystack = [
          row.contactName ?? '',
          row.accountLabel,
          row.lastMessagePreview ?? '',
          row.lastMessage ?? '',
          ...row.tags.map((tag) => tag.name),
        ]
          .join(' ')
          .toLocaleLowerCase('vi');
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const conversations = hasLimit
      ? filtered.slice(offset, offset + options.limit!)
      : offset > 0
        ? filtered.slice(offset)
        : filtered;
    const hasMore = hasLimit ? offset + options.limit! < filtered.length : false;

    const accounts = Array.from(accountsByKey.values()).sort((a, b) =>
      a.label.localeCompare(b.label, 'vi'),
    );
    const tags = Array.from(tagsById.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'vi'),
    );

    return {
      conversations,
      accounts,
      tags,
      total: filtered.length,
      totalAll: allMerged.length,
      unreadTotal: allMerged.filter((row) => row.unreadCount > 0).length,
      unansweredTotal: allMerged.filter((row) => row.needsReply).length,
      hasMore,
    };
  }

  /**
   * SQL-paged fast path for production lists (handles 10k+ Zalo threads in
   * <100ms): fetches only the top `offset + limit + 1` rows per source with
   * filters pushed down into SQL, alongside lightweight aggregate counts and
   * account/tag catalogs.
   */
  private async listConversationsFast(
    userId: string,
    options: ListUnifiedConversationsOptions,
    includeMessages: boolean,
    offset: number,
  ): Promise<ListUnifiedConversationsResult> {
    const limit = options.limit!;
    const windowSize = offset + limit + 1;
    const includeFb = !options.source || options.source === 'FACEBOOK';
    const includeZalo = !options.source || options.source === 'ZALO';
    const emptyMeta = {
      accounts: [] as {
        id: string;
        label: string;
        avatarUrl: string | null;
        status: string;
      }[],
      tags: [] as UnifiedTag[],
      totalAll: 0,
      unreadTotal: 0,
      unansweredTotal: 0,
    };

    const sharedFilter = {
      ...(options.orgId !== undefined ? { orgId: options.orgId } : {}),
      onlyUnanswered: options.onlyUnanswered,
      unreadOnly: options.unreadOnly,
      accountId: options.accountId,
      q: options.q,
      tagIds: options.tagIds,
      limit: windowSize,
      offset: 0,
    };

    const [fbMeta, zaloMeta, facebook, zalo] = await Promise.all([
      includeFb
        ? this.inboxQuery.getUnifiedMeta(userId, options.orgId)
        : Promise.resolve(emptyMeta),
      includeZalo
        ? this.zaloInboxQuery.getUnifiedMeta(userId, options.orgId)
        : Promise.resolve(emptyMeta),
      includeFb
        ? this.inboxQuery.listConversations(userId, {
            ...sharedFilter,
            ...(includeMessages ? {} : { messagesLimit: 1 }),
          })
        : Promise.resolve({ conversations: [] }),
      includeZalo
        ? this.zaloInboxQuery.listConversations(userId, {
            ...sharedFilter,
            includeMessages,
          })
        : Promise.resolve({ conversations: [], hasMore: false }),
    ]);

    const merged = [
      ...(facebook.conversations ?? []).map((conversation) =>
        mapFacebookConversation(conversation, includeMessages),
      ),
      ...(zalo.conversations ?? []).map((conversation) =>
        mapZaloConversation(conversation, includeMessages),
      ),
    ];
    merged.sort(compareUnifiedConversations);

    const conversations = merged.slice(offset, offset + limit);
    const hasMore =
      merged.length > offset + limit ||
      Boolean('hasMore' in zalo && zalo.hasMore) ||
      (facebook.conversations?.length ?? 0) >= windowSize;

    const accounts: UnifiedAccount[] = [
      ...fbMeta.accounts.map((a) => ({
        ...a,
        source: 'FACEBOOK' as const,
      })),
      ...zaloMeta.accounts.map((a) => ({
        ...a,
        source: 'ZALO' as const,
      })),
    ].sort((a, b) => a.label.localeCompare(b.label, 'vi'));

    const tagsById = new Map<string, UnifiedTag>();
    for (const tag of [...fbMeta.tags, ...zaloMeta.tags]) {
      if (!tagsById.has(tag.id)) tagsById.set(tag.id, tag);
    }
    const tags = Array.from(tagsById.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'vi'),
    );

    const totalAll = fbMeta.totalAll + zaloMeta.totalAll;
    const unreadTotal = fbMeta.unreadTotal + zaloMeta.unreadTotal;
    const unansweredTotal = fbMeta.unansweredTotal + zaloMeta.unansweredTotal;
    const hasNarrowFilter = Boolean(
      options.q?.trim() || options.accountId || options.tagIds?.length,
    );
    const total = hasNarrowFilter
      ? hasMore
        ? offset + conversations.length + 1
        : offset + conversations.length
      : options.unreadOnly
        ? unreadTotal
        : options.onlyUnanswered
          ? unansweredTotal
          : totalAll;

    return {
      conversations,
      accounts,
      tags,
      total,
      totalAll,
      unreadTotal,
      unansweredTotal,
      hasMore,
    };
  }
}

function compareUnifiedConversations(
  a: UnifiedConversation,
  b: UnifiedConversation,
): number {
  const manualOrder = (b.markedUnreadAt ?? '').localeCompare(
    a.markedUnreadAt ?? '',
  );
  if (manualOrder) return manualOrder;
  const aTime = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
  const bTime = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
  if (a.pinnedAt && b.pinnedAt) return bTime === aTime ? 0 : bTime - aTime;
  if (a.pinnedAt) return -1;
  if (b.pinnedAt) return 1;
  return bTime - aTime;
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

function facebookAttachmentFallback(
  attachmentType?: string | null,
): string | null {
  switch (attachmentType) {
    case 'image':
      return '[Hình ảnh]';
    case 'video':
      return '[Video]';
    case 'sticker':
      return '[Sticker]';
    case 'audio':
      return '[Tin nhắn thoại]';
    case 'file':
      return '[Tệp đính kèm]';
    default:
      return null;
  }
}

function mapFacebookConversation(
  conversation: FacebookConversation,
  includeMessages: boolean,
): UnifiedConversation {
  const messages = conversation.messages ?? [];
  const lastMessage = messages[messages.length - 1] ?? null;
  const rawText = lastMessage?.message?.trim() || null;
  const attachmentPreview = facebookAttachmentFallback(
    lastMessage?.attachments?.[0]?.type,
  );
  const tags: UnifiedTag[] = (conversation.customer?.tags ?? []).map((tag) => ({
    id: tag.id,
    name: tag.name,
    color: tag.color,
  }));

  return {
    id: conversation.threadId,
    source: 'FACEBOOK',
    threadType: 'USER',
    accountId: conversation.page?.id ?? '',
    accountLabel: conversation.page?.name ?? 'Facebook',
    accountAvatarUrl: conversation.page?.pictureUrl ?? null,
    accountStatus: 'connected',
    contactName: conversation.customer?.name ?? null,
    // Facebook's Send API does not expose a customer profile picture.
    avatarUrl: null,
    lastMessage: lastMessage?.message ?? null,
    lastMessagePreview: rawText ?? attachmentPreview,
    lastMessageIsFromSelf:
      typeof lastMessage?.isFromPage === 'boolean'
        ? lastMessage.isFromPage
        : !conversation.needsReply,
    lastMessageAt: conversation.updatedTime ?? null,
    needsReply: conversation.needsReply,
    unreadCount: conversation.unreadCount,
    markedUnreadAt: conversation.markedUnreadAt ?? null,
    pinnedAt: conversation.pinnedAt ?? null,
    messageCount: conversation.messageCount,
    tags,
    messages: includeMessages ? messages : [],
  };
}

function mapZaloConversation(
  conversation: ZaloConversation,
  includeMessages: boolean,
): UnifiedConversation {
  const tags: UnifiedTag[] = (conversation.tags ?? []).map((tag) => ({
    id: tag.id,
    name: tag.name,
    color: tag.color,
  }));
  const lastMessage = conversation.lastMessage ?? null;

  return {
    id: conversation.conversationId,
    source: 'ZALO',
    threadType: conversation.threadType,
    accountId: conversation.account?.accountId ?? '',
    accountLabel: conversation.account?.name ?? 'Zalo',
    accountAvatarUrl: conversation.account?.avatarUrl ?? null,
    accountStatus: conversation.account?.status ?? 'connected',
    contactName: conversation.name ?? null,
    avatarUrl: conversation.avatarUrl ?? null,
    lastMessage,
    lastMessagePreview: lastMessage,
    lastMessageIsFromSelf: !conversation.needsReply,
    lastMessageAt: conversation.lastMessageAt ?? null,
    needsReply: conversation.needsReply,
    unreadCount: conversation.unreadCount,
    markedUnreadAt: conversation.markedUnreadAt ?? null,
    pinnedAt: conversation.pinnedAt ?? null,
    messageCount: conversation.messageCount,
    tags,
    messages: includeMessages ? (conversation.messages ?? []) : [],
  };
}
