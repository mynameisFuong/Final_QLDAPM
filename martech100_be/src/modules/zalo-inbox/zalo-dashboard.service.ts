import { Injectable } from '@nestjs/common';
import { Prisma, ZaloThreadType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** How many nicks/contacts ride along in a leaderboard before it's truncated. */
const LEADERBOARD_SIZE = 10;

/**
 * Terminal `ZaloBulkRecipient.status` values that mean the customer could
 * never be reached — mirrors the FE's `failedStatuses` in bulk-reasons.ts.
 * `SUCCESS` and `SKIPPED` are terminal too but aren't failures.
 */
const FAILED_RECIPIENT_STATUSES: readonly string[] = [
  'NOT_FOUND',
  'SEARCH_RESTRICTED',
  'CANNOT_MESSAGE',
  'SELF_SEND',
  'UNVERIFIED',
  'CONNECTION_ERROR',
  'UNKNOWN_ERROR',
];
const PENDING_RECIPIENT_STATUSES: readonly string[] = ['PENDING', 'PROCESSING'];
const PENDING_MESSAGE_STATUSES: readonly string[] = ['PENDING', 'SENDING'];

/**
 * Org-wide Zalo stats: every nick belonging to a set of users, rolled up
 * into one dashboard. Unlike `ZaloInboxQueryService` (one user's own
 * inbox), every query here is pre-scoped to a caller-supplied list of
 * `userId`s — the org membership check happens one layer up, in
 * `OrganizationsService`.
 */
@Injectable()
export class ZaloDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(
    userIds: string[],
    filters?: { tagId?: string; dateFrom?: string; dateTo?: string },
  ) {
    if (userIds.length === 0) {
      return this.emptyDashboard();
    }

    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      // A nick that has been disconnected drops off the dashboard entirely,
      // same as it already drops out of the inbox list.
      where: { userId: { in: userIds }, status: { not: 'DISCONNECTED' } },
      select: {
        id: true,
        userId: true,
        displayName: true,
        avatarUrl: true,
        status: true,
        lastSyncedAt: true,
      },
    });
    const accountIds = accounts.map((account) => account.id);
    if (accountIds.length === 0) {
      return this.emptyDashboard();
    }

    const owners = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true, email: true },
    });
    const ownerById = new Map(owners.map((owner) => [owner.id, owner]));

    const conversationWhere: Prisma.ZaloConversationWhereInput = {
      accountId: { in: accountIds },
      ...(filters?.tagId ? { tags: { some: { tagId: filters.tagId } } } : {}),
    };
    const conversations = await this.prisma.zaloConversation.findMany({
      where: conversationWhere,
      select: {
        id: true,
        accountId: true,
        threadType: true,
        displayName: true,
        avatarUrl: true,
        lastMessageAt: true,
      },
    });
    const conversationsByAccount = this.groupBy(
      conversations,
      (conversation) => conversation.accountId,
    );

    const sentCounts = await this.countSentMessagesByConversation(
      conversations.map((conversation) => conversation.id),
      this.toDateRange(filters?.dateFrom, filters?.dateTo),
    );

    // Tags are scoped per user now, not per nick, so a count via the
    // Prisma relation would include conversations outside this dashboard's
    // account scope (e.g. a disconnected nick already excluded above) —
    // group over the already-scoped `accountIds` instead.
    const tags = await this.prisma.zaloTag.findMany({
      where: { userId: { in: userIds } },
      orderBy: { name: 'asc' },
    });
    const tagCounts = await this.prisma.zaloConversationTag.groupBy({
      by: ['tagId'],
      where: { conversation: { accountId: { in: accountIds } } },
      _count: { _all: true },
    });
    const countByTagId = new Map(
      tagCounts.map((row) => [row.tagId, row._count._all]),
    );

    const accountSummaries = accounts.map((account) => {
      const owned = conversationsByAccount.get(account.id) ?? [];
      const individualCount = owned.filter(
        (conversation) => conversation.threadType === ZaloThreadType.USER,
      ).length;
      const groupCount = owned.filter(
        (conversation) => conversation.threadType === ZaloThreadType.GROUP,
      ).length;
      const messageCount = owned.reduce(
        (sum, conversation) => sum + (sentCounts.get(conversation.id) ?? 0),
        0,
      );
      const owner = ownerById.get(account.userId);

      return {
        accountId: account.id,
        name: account.displayName,
        avatarUrl: account.avatarUrl,
        status: account.status,
        lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
        owner: owner
          ? { userId: owner.id, username: owner.username, email: owner.email }
          : null,
        conversationCount: owned.length,
        individualCount,
        groupCount,
        messageCount,
      };
    });

    const topSenders = [...accountSummaries]
      .sort((a, b) => b.messageCount - a.messageCount)
      .slice(0, LEADERBOARD_SIZE);

    const topContacts = [...conversations]
      .map((conversation) => ({
        conversationId: conversation.id,
        accountId: conversation.accountId,
        name: conversation.displayName,
        avatarUrl: conversation.avatarUrl,
        threadType: conversation.threadType,
        lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
        messageCount: sentCounts.get(conversation.id) ?? 0,
      }))
      .sort((a, b) => b.messageCount - a.messageCount)
      .slice(0, LEADERBOARD_SIZE);

    return {
      accounts: accountSummaries,
      totals: {
        accountCount: accounts.length,
        individualCount: conversations.filter(
          (conversation) => conversation.threadType === ZaloThreadType.USER,
        ).length,
        groupCount: conversations.filter(
          (conversation) => conversation.threadType === ZaloThreadType.GROUP,
        ).length,
        messageCount: Array.from(sentCounts.values()).reduce(
          (sum, count) => sum + count,
          0,
        ),
      },
      topSenders,
      topContacts,
      tags: tags.map((tag) => ({
        id: tag.id,
        ownerId: tag.userId,
        ownerUsername: ownerById.get(tag.userId)?.username ?? null,
        name: tag.name,
        color: tag.color,
        conversationCount: countByTagId.get(tag.id) ?? 0,
      })),
    };
  }

  /**
   * Messages sent per calendar day (UTC) across every nick in scope — for
   * the dashboard's daily timeline chart, split into regular (1-1/group)
   * and bulk-campaign sends so the chart can plot both as separate lines.
   * Days with no messages are zero-filled so a line never silently skips a
   * gap.
   */
  async getDailyMessageCounts(
    userIds: string[],
    filters: {
      tagId?: string;
      /** Narrows to these nicks only — the FE's "Lọc theo nick" filter. */
      accountIds?: string[];
      dateFrom: string;
      dateTo: string;
    },
  ): Promise<
    { date: string; messageCount: number; bulkMessageCount: number }[]
  > {
    if (userIds.length === 0)
      return this.zeroFilledDailyCounts(filters.dateFrom, filters.dateTo);

    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      // Keeps the timeline consistent with the rest of the dashboard: a
      // disconnected nick's messages no longer count toward any total.
      where: { userId: { in: userIds }, status: { not: 'DISCONNECTED' } },
      select: { id: true },
    });
    let accountIds = accounts.map((account) => account.id);
    if (filters.accountIds) {
      const allowed = new Set(filters.accountIds);
      accountIds = accountIds.filter((id) => allowed.has(id));
    }

    // Bulk campaigns are scoped by userId, same as `getBulkStats` — a
    // campaign's `accountId` is never revisited once the nick that sent it
    // is disconnected or removed, so the bulk line isn't gated on today's
    // connected-accounts list the way the regular-message line is.
    const [countByDay, bulkCountByDay] = await Promise.all([
      accountIds.length > 0
        ? this.countMessagesByDay(accountIds, filters)
        : Promise.resolve(new Map<string, number>()),
      this.countBulkMessagesByDay(userIds, filters),
    ]);

    return this.zeroFilledDailyCounts(
      filters.dateFrom,
      filters.dateTo,
      countByDay,
      bulkCountByDay,
    );
  }

  /** Regular (1-1/group) messages sent per day, grouped by `sentAt`. */
  private async countMessagesByDay(
    accountIds: string[],
    filters: { tagId?: string; dateFrom: string; dateTo: string },
  ): Promise<Map<string, number>> {
    const conversations = await this.prisma.zaloConversation.findMany({
      where: {
        accountId: { in: accountIds },
        ...(filters.tagId ? { tags: { some: { tagId: filters.tagId } } } : {}),
      },
      select: { id: true },
    });
    const conversationIds = conversations.map(
      (conversation) => conversation.id,
    );
    if (conversationIds.length === 0) return new Map();

    const messages = await this.prisma.zaloMessage.findMany({
      where: {
        conversationId: { in: conversationIds },
        isFromSelf: true,
        deletedAt: null,
        sentAt: this.toDateRange(filters.dateFrom, filters.dateTo),
      },
      select: { sentAt: true },
    });

    const countByDay = new Map<string, number>();
    for (const message of messages) {
      const day = message.sentAt.toISOString().slice(0, 10);
      countByDay.set(day, (countByDay.get(day) ?? 0) + 1);
    }
    return countByDay;
  }

  /**
   * Bulk-campaign messages successfully sent per day, grouped by
   * `confirmedAt` — the timestamp the worker stamps in the same write that
   * flips a message to `SENT` (see `zalo-bulk.worker.ts`).
   */
  private async countBulkMessagesByDay(
    userIds: string[],
    filters: {
      /** Narrows to these nicks only — the FE's "Lọc theo nick" filter. */
      accountIds?: string[];
      dateFrom: string;
      dateTo: string;
    },
  ): Promise<Map<string, number>> {
    const campaigns = await this.prisma.zaloBulkCampaign.findMany({
      where: {
        userId: { in: userIds },
        ...(filters.accountIds ? { accountId: { in: filters.accountIds } } : {}),
      },
      select: { id: true },
    });
    const campaignIds = campaigns.map((campaign) => campaign.id);
    if (campaignIds.length === 0) return new Map();

    const messages = await this.prisma.zaloBulkMessage.findMany({
      where: {
        status: 'SENT',
        recipient: { campaignId: { in: campaignIds } },
        confirmedAt: this.toDateRange(filters.dateFrom, filters.dateTo),
      },
      select: { confirmedAt: true },
    });

    const countByDay = new Map<string, number>();
    for (const message of messages) {
      if (!message.confirmedAt) continue;
      const day = message.confirmedAt.toISOString().slice(0, 10);
      countByDay.set(day, (countByDay.get(day) ?? 0) + 1);
    }
    return countByDay;
  }

  /**
   * Bulk-sending stats across every nick in scope: how many campaigns,
   * customers reached/failed, and individual messages sent/failed. Powers
   * the dashboard's "Gửi hàng loạt" section.
   */
  async getBulkStats(
    userIds: string[],
    filters?: { accountIds?: string[]; dateFrom?: string; dateTo?: string },
  ) {
    if (userIds.length === 0) return this.emptyBulkStats();

    const campaigns = await this.prisma.zaloBulkCampaign.findMany({
      where: {
        userId: { in: userIds },
        ...(filters?.accountIds
          ? { accountId: { in: filters.accountIds } }
          : {}),
        ...(filters?.dateFrom || filters?.dateTo
          ? { createdAt: this.toDateRange(filters.dateFrom, filters.dateTo) }
          : {}),
      },
      select: { id: true, status: true },
    });
    if (campaigns.length === 0) return this.emptyBulkStats();
    const campaignIds = campaigns.map((campaign) => campaign.id);

    const campaignCountByStatus = new Map<string, number>();
    for (const campaign of campaigns)
      campaignCountByStatus.set(
        campaign.status,
        (campaignCountByStatus.get(campaign.status) ?? 0) + 1,
      );

    const [recipientGroups, messageGroups] = await Promise.all([
      this.prisma.zaloBulkRecipient.groupBy({
        by: ['status'],
        where: { campaignId: { in: campaignIds } },
        _count: { _all: true },
      }),
      this.prisma.zaloBulkMessage.groupBy({
        by: ['status'],
        where: { recipient: { campaignId: { in: campaignIds } } },
        _count: { _all: true },
      }),
    ]);
    const recipientCountByStatus = new Map(
      recipientGroups.map((group) => [group.status, group._count._all]),
    );
    const messageCountByStatus = new Map(
      messageGroups.map((group) => [group.status, group._count._all]),
    );
    const sumStatuses = (
      counts: Map<string, number>,
      statuses: readonly string[],
    ) => statuses.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0);
    const total = (counts: Map<string, number>) =>
      Array.from(counts.values()).reduce((sum, count) => sum + count, 0);

    return {
      campaigns: {
        total: campaigns.length,
        running: campaignCountByStatus.get('RUNNING') ?? 0,
        paused: campaignCountByStatus.get('PAUSED') ?? 0,
        completed: campaignCountByStatus.get('COMPLETED') ?? 0,
        cancelled: campaignCountByStatus.get('CANCELLED') ?? 0,
        draft: campaignCountByStatus.get('DRAFT') ?? 0,
      },
      recipients: {
        total: total(recipientCountByStatus),
        success: recipientCountByStatus.get('SUCCESS') ?? 0,
        failed: sumStatuses(recipientCountByStatus, FAILED_RECIPIENT_STATUSES),
        pending: sumStatuses(
          recipientCountByStatus,
          PENDING_RECIPIENT_STATUSES,
        ),
      },
      messages: {
        total: total(messageCountByStatus),
        sent: messageCountByStatus.get('SENT') ?? 0,
        failed: messageCountByStatus.get('REJECTED') ?? 0,
        pending: sumStatuses(messageCountByStatus, PENDING_MESSAGE_STATUSES),
        skipped: messageCountByStatus.get('SKIPPED') ?? 0,
        unknown: messageCountByStatus.get('UNKNOWN') ?? 0,
      },
    };
  }

  private emptyBulkStats() {
    return {
      campaigns: {
        total: 0,
        running: 0,
        paused: 0,
        completed: 0,
        cancelled: 0,
        draft: 0,
      },
      recipients: { total: 0, success: 0, failed: 0, pending: 0 },
      messages: {
        total: 0,
        sent: 0,
        failed: 0,
        pending: 0,
        skipped: 0,
        unknown: 0,
      },
    };
  }

  /** Every calendar day from `dateFrom` to `dateTo` (inclusive), counts defaulting to 0. */
  private zeroFilledDailyCounts(
    dateFrom: string,
    dateTo: string,
    countByDay: Map<string, number> = new Map(),
    bulkCountByDay: Map<string, number> = new Map(),
  ): { date: string; messageCount: number; bulkMessageCount: number }[] {
    const start = new Date(dateFrom.slice(0, 10));
    const end = new Date(dateTo.slice(0, 10));
    const days: {
      date: string;
      messageCount: number;
      bulkMessageCount: number;
    }[] = [];
    for (
      const cursor = new Date(start);
      cursor.getTime() <= end.getTime();
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    ) {
      const key = cursor.toISOString().slice(0, 10);
      days.push({
        date: key,
        messageCount: countByDay.get(key) ?? 0,
        bulkMessageCount: bulkCountByDay.get(key) ?? 0,
      });
    }
    return days;
  }

  /** Messages this nick sent, grouped by conversation id. */
  private async countSentMessagesByConversation(
    conversationIds: string[],
    sentAt?: Prisma.DateTimeFilter,
  ): Promise<Map<string, number>> {
    if (conversationIds.length === 0) return new Map();

    const groups = await this.prisma.zaloMessage.groupBy({
      by: ['conversationId'],
      where: {
        conversationId: { in: conversationIds },
        isFromSelf: true,
        deletedAt: null,
        ...(sentAt ? { sentAt } : {}),
      },
      _count: { _all: true },
    });
    return new Map(
      groups.map((group) => [group.conversationId, group._count._all]),
    );
  }

  /**
   * `dateTo` is inclusive and, when given as a bare date (no time), stretches
   * to the end of that day — otherwise a filter like `dateTo=2026-01-01`
   * would silently exclude every message sent that day.
   */
  private toDateRange(
    dateFrom?: string,
    dateTo?: string,
  ): Prisma.DateTimeFilter | undefined {
    if (!dateFrom && !dateTo) return undefined;

    const range: Prisma.DateTimeFilter = {};
    if (dateFrom) range.gte = new Date(dateFrom);
    if (dateTo) {
      const hasTime = dateTo.includes('T');
      const end = new Date(dateTo);
      if (!hasTime) end.setHours(23, 59, 59, 999);
      range.lte = end;
    }
    return range;
  }

  private groupBy<T, K>(rows: T[], keyFn: (row: T) => K): Map<K, T[]> {
    const map = new Map<K, T[]>();
    for (const row of rows) {
      const key = keyFn(row);
      const bucket = map.get(key);
      if (bucket) bucket.push(row);
      else map.set(key, [row]);
    }
    return map;
  }

  private emptyDashboard() {
    return {
      accounts: [] as unknown[],
      totals: {
        accountCount: 0,
        individualCount: 0,
        groupCount: 0,
        messageCount: 0,
      },
      topSenders: [] as unknown[],
      topContacts: [] as unknown[],
      tags: [] as unknown[],
    };
  }
}
