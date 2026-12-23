import { channelScope } from '../../common/channel-scope';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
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

/**
 * `messagesTake` of 0 for the conversation list: a thread's preview is
 * already carried on the row itself (`lastMessage`/`lastMessageAt`), so the
 * list screen has no need to drag every conversation's message rows (and
 * their reactions/pins) along just to render it — that's what was bloating
 * the inbox-list payload. A single conversation opened via `getConversation`
 * still asks for the real page of messages.
 */
function conversationInclude(messagesTake: number) {
  return {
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
      take: messagesTake,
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
}

const CONVERSATION_INCLUDE = conversationInclude(MESSAGES_PER_PAGE);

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

  private async mcpAccounts(userId: string, orgId?: string) {
    const scope = channelScope.getStore();
    if (scope?.platform === 'zalo') return scope.ids;
    if (orgId === undefined) return undefined;
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      select: { id: true },
    });
    if (!membership) throw new ForbiddenException();
    const assignments = await this.prisma.mcpOrganizationSource.findMany({
      where: { orgId, kind: 'ZALO_ACCOUNT' },
      select: { sourceId: true },
    });
    return assignments.map((row) => row.sourceId);
  }

  async getHubSummary(userId: string, orgId?: string) {
    const accountIds = await this.mcpAccounts(userId, orgId);
    const rows = await this.prisma.zaloConversation.findMany({
      where: {
        account: { userId, status: { not: 'DISCONNECTED' } },
        ...(accountIds !== undefined ? { accountId: { in: accountIds } } : {}),
      },
      select: {
        threadType: true,
        updatedAt: true,
        account: { select: { lastSyncedAt: true } },
        _count: {
          select: {
            messages: { where: { deletedAt: null, hiddenForSelfAt: null } },
          },
        },
      },
    });
    // Match the inbox's exclusion of old, empty group membership records.
    const current = rows.filter(
      (row) =>
        row.account.lastSyncedAt === null ||
        row.updatedAt >= row.account.lastSyncedAt,
    );
    return {
      messageCount: current.reduce((sum, row) => sum + row._count.messages, 0),
      customerCount: current.filter((row) => row.threadType !== 'GROUP').length,
    };
  }

  private async findUnreadConversationIds(
    userId: string,
    accountIds?: string[],
  ): Promise<string[]> {
    if (accountIds !== undefined && accountIds.length === 0) return [];
    const accountClause =
      accountIds !== undefined
        ? Prisma.sql`AND a.id IN (${Prisma.join(accountIds)})`
        : Prisma.empty;

    if (!this.state) {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT c.id
        FROM zalo_conversations c
        JOIN zalo_personal_connections a ON a.id = c.zalo_account_id
        WHERE a.user_id = ${userId}
          AND a.status != 'DISCONNECTED'
          ${accountClause}
          AND NOT (
            c.thread_type = 'GROUP'
            AND c.last_message_at IS NULL
            AND a.last_synced_at IS NOT NULL
            AND c.updated_at < a.last_synced_at
          )
          AND c.unread_count > 0
      `);
      return rows.map((row) => row.id);
    }

    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT c.id
      FROM zalo_conversation_preferences p
      JOIN zalo_conversations c ON c.id = p.conversation_id
      JOIN zalo_personal_connections a ON a.id = c.zalo_account_id
      WHERE p.user_id = ${userId}
        AND a.user_id = ${userId}
        AND a.status != 'DISCONNECTED'
        ${accountClause}
        AND NOT (
          c.thread_type = 'GROUP'
          AND c.last_message_at IS NULL
          AND a.last_synced_at IS NOT NULL
          AND c.updated_at < a.last_synced_at
        )
        AND (p.marked_unread = 1 OR p.legacy_unread_count > 0)
      UNION
      SELECT DISTINCT m.conversation_id AS id
      FROM zalo_messages m
      JOIN zalo_conversations c ON c.id = m.conversation_id
      JOIN zalo_personal_connections a ON a.id = c.zalo_account_id
      LEFT JOIN zalo_conversation_preferences p
        ON p.conversation_id = m.conversation_id AND p.user_id = ${userId}
      WHERE a.user_id = ${userId}
        AND a.status != 'DISCONNECTED'
        ${accountClause}
        AND NOT (
          c.thread_type = 'GROUP'
          AND c.last_message_at IS NULL
          AND a.last_synced_at IS NOT NULL
          AND c.updated_at < a.last_synced_at
        )
        AND m.is_from_self = 0
        AND m.hidden_for_self_at IS NULL
        AND m.deleted_at IS NULL
        AND m.undone_at IS NULL
        AND m.inbox_received_at IS NOT NULL
        AND (p.read_at IS NULL OR m.inbox_received_at > p.read_at)
    `);
    return rows.map((row) => row.id);
  }

  private async computeUnreadTotal(
    userId: string,
    accountIds?: string[],
  ): Promise<number> {
    const unreadIds = await this.findUnreadConversationIds(userId, accountIds);
    return unreadIds.length;
  }

  async getUnifiedMeta(userId: string, orgId?: string) {
    const accountIds = await this.mcpAccounts(userId, orgId);
    if (accountIds !== undefined && accountIds.length === 0) {
      return {
        accounts: [] as {
          id: string;
          label: string;
          avatarUrl: string | null;
          status: string;
        }[],
        tags: [] as { id: string; name: string; color: string }[],
        totalAll: 0,
        unreadTotal: 0,
        unansweredTotal: 0,
      };
    }

    const accountClause =
      accountIds !== undefined
        ? Prisma.sql`AND a.id IN (${Prisma.join(accountIds)})`
        : Prisma.empty;

    const [accounts, tags, statsRows, unreadIds] = await Promise.all([
      this.prisma.zaloPersonalConnection.findMany({
        where: {
          userId,
          status: { not: 'DISCONNECTED' },
          ...(accountIds !== undefined ? { id: { in: accountIds } } : {}),
        },
        select: {
          id: true,
          displayName: true,
          avatarUrl: true,
          status: true,
        },
      }),
      this.prisma.zaloTag.findMany({
        where: { userId },
        select: { id: true, name: true, color: true },
      }),
      this.prisma.$queryRaw<
        {
          totalAll: bigint | number;
          unansweredTotal: bigint | number | null;
        }[]
      >(Prisma.sql`
        SELECT
          COUNT(*) AS totalAll,
          SUM(CASE WHEN c.last_message_from_self = 0 THEN 1 ELSE 0 END) AS unansweredTotal
        FROM zalo_conversations c
        JOIN zalo_personal_connections a ON a.id = c.zalo_account_id
        WHERE a.user_id = ${userId}
          AND a.status != 'DISCONNECTED'
          ${accountClause}
          AND NOT (
            c.thread_type = 'GROUP'
            AND c.last_message_at IS NULL
            AND a.last_synced_at IS NOT NULL
            AND c.updated_at < a.last_synced_at
          )
      `),
      this.findUnreadConversationIds(userId, accountIds),
    ]);

    const stats = statsRows[0];
    return {
      accounts: accounts.map((account) => ({
        id: account.id,
        label: account.displayName?.trim() || 'Zalo',
        avatarUrl: account.avatarUrl,
        status: account.status.toLowerCase(),
      })),
      tags,
      totalAll: Number(stats?.totalAll ?? 0),
      unreadTotal: unreadIds.length,
      unansweredTotal: Number(stats?.unansweredTotal ?? 0),
    };
  }

  async listConversations(
    userId: string,
    options?: {
      orgId?: string;
      accountId?: string;
      q?: string;
      onlyUnanswered?: boolean;
      unreadOnly?: boolean;
      tagIds?: string[];
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
      offset?: number;
      includeMessages?: boolean;
    },
  ) {
    // Pagination is opt-in: internal callers (the unified Facebook+Zalo
    // inbox, the org-admin "view a member's inbox" tool) omit `limit` and
    // keep getting the full list, exactly as before. Only the Zalo inbox's
    // own HTTP controller passes `limit`, defaulting it to
    // `CONVERSATIONS_PAGE_SIZE`.
    const accountIds = await this.mcpAccounts(userId, options?.orgId);
    const limit = options?.limit;
    // The paged inbox-list screen (the one `limit` identifies) renders a
    // thread's preview off `lastMessage`/`lastMessageAt` alone — it has not
    // been opened, so there is no reason to pull any of its messages along.
    // Clicking a thread open fetches its real messages via `getConversation`.
    const isPagedList = typeof limit === 'number';
    const messagesTake =
      options?.includeMessages === false
        ? 0
        : options?.includeMessages === true
          ? MESSAGES_PER_PAGE
          : isPagedList
            ? 0
            : MESSAGES_PER_PAGE;
    const search = options?.q?.trim();

    const scopedAccountIds = options?.accountId
      ? accountIds !== undefined
        ? accountIds.filter((id) => id === options.accountId)
        : [options.accountId]
      : accountIds;

    let unreadIdFilter: string[] | undefined;
    if (options?.unreadOnly && typeof this.prisma.$queryRaw === 'function') {
      unreadIdFilter = await this.findUnreadConversationIds(
        userId,
        scopedAccountIds,
      );
      if (unreadIdFilter.length === 0) {
        return { conversations: [], hasMore: false, unreadTotal: 0 };
      }
    }

    const shouldComputeUnreadTotal =
      isPagedList &&
      (options?.offset ?? 0) === 0 &&
      !options?.unreadOnly &&
      !search &&
      !options?.tagIds?.length &&
      !options?.dateFrom &&
      !options?.dateTo &&
      typeof this.prisma.$queryRaw === 'function';

    const unreadTotalPromise = shouldComputeUnreadTotal
      ? this.computeUnreadTotal(userId, scopedAccountIds)
      : Promise.resolve(undefined);

    const [page, computedUnreadTotal] = await Promise.all([
      this.prisma.zaloConversation.findMany({
        where: {
          ...(unreadIdFilter ? { id: { in: unreadIdFilter } } : {}),
          // A nick the user has disconnected drops out of the inbox list too,
          // same as it already drops out of the integration card.
          account: { userId, status: { not: 'DISCONNECTED' } },
          ...(accountIds !== undefined
            ? {
                accountId: {
                  in: options?.accountId
                    ? accountIds.filter((id) => id === options.accountId)
                    : accountIds,
                },
              }
            : options?.accountId
              ? { accountId: options.accountId }
              : {}),
          ...(search
            ? {
                OR: [
                  { displayName: { contains: search } },
                  { lastMessage: { contains: search } },
                  { account: { displayName: { contains: search } } },
                  { tags: { some: { tag: { name: { contains: search } } } } },
                ],
              }
            : {}),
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
        include: conversationInclude(messagesTake),
        orderBy: [
          { markedUnreadAt: 'desc' },
          { pinnedAt: 'desc' },
          { lastMessageAt: 'desc' },
          { updatedAt: 'desc' },
        ],
        ...(isPagedList
          ? {
              skip: options?.offset ?? 0,
              // One extra row answers "is there another page?" without a COUNT.
              take: limit + 1,
            }
          : {}),
      }),
      unreadTotalPromise,
    ]);
    const hasMore = isPagedList && page.length > limit;
    const conversations = isPagedList ? page.slice(0, limit) : page;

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
        // membership as an empty conversation. Hide only those legacy empty
        // group stubs — never hide real 1-1 threads or groups with messages
        // when `lastSyncedAt` advances on a manual sync.
        .filter(
          (conversation) =>
            !(
              conversation.threadType === 'GROUP' &&
              conversation.lastMessageAt === null &&
              conversation._count.messages === 0 &&
              conversation.account.lastSyncedAt !== null &&
              conversation.updatedAt < conversation.account.lastSyncedAt
            ),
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
      const filteredRows = rows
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
        .sort(
          (a, b) =>
            (b.markedUnreadAt ?? '').localeCompare(a.markedUnreadAt ?? '') ||
            (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? ''),
        );
      return {
        conversations: filteredRows,
        hasMore,
        ...(computedUnreadTotal !== undefined
          ? { unreadTotal: computedUnreadTotal }
          : options?.unreadOnly
            ? { unreadTotal: filteredRows.length }
            : {}),
      };
    }
    // No state service registered: `unreadCount` here is the plain DB
    // column, the closest available approximation of "unread" without it.
    const finalConversations = options?.unreadOnly
      ? result.conversations.filter((c) => c.unreadCount > 0)
      : result.conversations;
    return {
      ...result,
      conversations: finalConversations,
      ...(computedUnreadTotal !== undefined
        ? { unreadTotal: computedUnreadTotal }
        : options?.unreadOnly
          ? { unreadTotal: finalConversations.length }
          : {}),
    };
  }

  async getConversation(
    userId: string,
    conversationId: string,
    orgId?: string,
  ) {
    const accountIds = await this.mcpAccounts(userId, orgId);
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: {
        id: conversationId,
        account: { userId, status: { not: 'DISCONNECTED' } },
        ...(accountIds !== undefined ? { accountId: { in: accountIds } } : {}),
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
    return this.setUnread(userId, conversationId, false);
  }

  async setUnread(userId: string, conversationId: string, unread: boolean) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        unread,
        syncToZalo: false,
      });
    await this.assertOwned(userId, conversationId);
    const updated = await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: {
        unreadCount: unread ? undefined : 0,
        markedUnreadAt: unread ? new Date() : null,
      },
    });
    if (!unread)
      await this.notifications.markReadByDedupeKey(
        userId,
        'INBOX_MESSAGE',
        conversationId,
      );
    return {
      conversationId,
      unreadCount: Math.max(
        updated.markedUnreadAt ? 1 : 0,
        updated.unreadCount,
      ),
      markedUnreadAt: updated.markedUnreadAt?.toISOString() ?? null,
    };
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
      unreadCount: Math.max(
        conversation.markedUnreadAt ? 1 : 0,
        conversation.unreadCount,
      ),
      markedUnreadAt: conversation.markedUnreadAt?.toISOString() ?? null,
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
