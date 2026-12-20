import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FacebookPage, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InsightsMetricRegistry } from './insights-metric.registry';
import { DAILY_COLUMNS, POST_COLUMNS, VIDEO_COLUMNS } from './insights-schema';
import { ListAllPostsDto } from './dto/list-all-posts.dto';
import { ListRawMetricsDto } from './dto/list-raw-metrics.dto';
import { ListTopPostsDto } from './dto/list-top-posts.dto';
import { ListVideosDto } from './dto/list-videos.dto';
import { InsightRangeDto } from './dto/insight-range.dto';
import {
  addDays,
  daysBetween,
  eachDay,
  formatDate,
  safeRatio,
  toUtcDate,
} from './insights.util';
import { I18nContext } from 'nestjs-i18n';

/** Columns that are counters and therefore safe to add up over a range. */
const NON_ADDITIVE_DAILY_COLUMNS = new Set([
  // A lifetime snapshot: the latest value in the range is what matters.
  'totalFollowers',
  // Derived from other totals; recomputed rather than summed.
  'netFollowerGrowth',
]);

/**
 * Unique-reach counters. Facebook already deduplicates people *within* each
 * day, but summing those daily values across a range double-counts anyone
 * reached on more than one day — a person only ever adds one reach to a
 * page. We don't have the per-user data needed to dedupe across days
 * ourselves, so the best honest stand-in is the single busiest day in the
 * range: a real observed value, and never an inflated one the way a sum is.
 */
const MAX_INSTEAD_OF_SUM_DAILY_COLUMNS = new Set([
  'reach',
  'reachOrganic',
  'reachPaid',
  'reachViral',
]);

export interface InsightsRange {
  from: Date;
  to: Date;
  days: number;
}

@Injectable()
export class InsightsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: InsightsMetricRegistry,
    private readonly configService: ConfigService,
  ) {}

  // -----------------------------------------------------------------------
  // Pages & catalog
  // -----------------------------------------------------------------------

  /**
   * Every connected Page, regardless of who connected it — any authenticated
   * user with access to the app can see its data once it has been synced.
   * Never exposes page tokens.
   */
  async listPages(allowedPageIds?: string[]) {
    const pages = await this.prisma.facebookPage.findMany({
      ...(allowedPageIds === undefined
        ? {}
        : { where: { id: { in: allowedPageIds } } }),
      select: {
        id: true,
        pageId: true,
        pageName: true,
        category: true,
        avatarUrl: true,
        isActive: true,
        linkStatus: true,
      },
      orderBy: { pageName: 'asc' },
    });

    const latest = await this.prisma.pageInsightDaily.groupBy({
      by: ['pageId'],
      where: { pageId: { in: pages.map((page) => page.id) } },
      _max: { date: true, syncedAt: true },
    });
    const byPage = new Map(latest.map((row) => [row.pageId, row]));

    // `groupBy` only maxes the grouped column itself, so a second lookup —
    // pinned to each page's own latest date — gets that day's follower
    // count without an N+1 query per page.
    const latestDateRows = latest
      .filter(
        (row): row is typeof row & { _max: { date: Date } } =>
          row._max.date !== null,
      )
      .map((row) => ({ pageId: row.pageId, date: row._max.date }));
    const followerRows = latestDateRows.length
      ? await this.prisma.pageInsightDaily.findMany({
          where: { OR: latestDateRows },
          select: { pageId: true, totalFollowers: true },
        })
      : [];
    const followersByPage = new Map(
      followerRows.map((row) => [row.pageId, row.totalFollowers]),
    );

    // Trailing 28-day totals, for sorting/ranking the page list by reach,
    // views or comments — the same window Facebook itself defaults to.
    const since = addDays(toUtcDate(new Date()), -27);
    const totals = await this.prisma.pageInsightDaily.groupBy({
      by: ['pageId'],
      where: {
        pageId: { in: pages.map((page) => page.id) },
        date: { gte: since },
      },
      _sum: {
        reach: true,
        impressions: true,
        engagements: true,
        reactions: true,
        comments: true,
        shares: true,
      },
    });
    const totalsByPage = new Map(totals.map((row) => [row.pageId, row._sum]));

    return pages.map((page) => {
      const sums = totalsByPage.get(page.id);
      return {
        ...page,
        /// False => Facebook listed the page but gave no access token, so it
        /// cannot be synced. Shown to the user as "chưa liên kết".
        isLinked: page.linkStatus === 'LINKED',
        lastInsightDate: byPage.get(page.id)?._max.date ?? null,
        lastSyncedAt: byPage.get(page.id)?._max.syncedAt ?? null,
        followersCount: followersByPage.get(page.id) ?? null,
        // Trailing 28-day totals (0 when the page has no insight rows yet).
        reach28d: sums?.reach ?? 0,
        impressions28d: sums?.impressions ?? 0,
        engagements28d: sums?.engagements ?? 0,
        reactions28d: sums?.reactions ?? 0,
        comments28d: sums?.comments ?? 0,
        shares28d: sums?.shares ?? 0,
      };
    });
  }

  /**
   * Post counts (across every connected page) for the `channels` overview
   * cards: all-time, today, and the trailing 7 days (today inclusive).
   */
  async getPostsSummary() {
    const startOfToday = toUtcDate(new Date());
    const startOfTomorrow = addDays(startOfToday, 1);
    const sevenDaysAgo = addDays(startOfToday, -6);

    const activePageFilter = { page: { isActive: true } };
    const [total, today, last7Days] = await Promise.all([
      this.prisma.pagePostInsight.count({ where: activePageFilter }),
      this.prisma.pagePostInsight.count({
        where: {
          ...activePageFilter,
          publishedAt: { gte: startOfToday, lt: startOfTomorrow },
        },
      }),
      this.prisma.pagePostInsight.count({
        where: {
          ...activePageFilter,
          publishedAt: { gte: sevenDaysAgo, lt: startOfTomorrow },
        },
      }),
    ]);

    return { total, today, last7Days };
  }

  /**
   * The Martech100 homepage: one roll-up across every linked, active Page —
   * totals, a day-by-day trend, a Page leaderboard and the newest posts.
   * Unlike `getOverview`, this is never scoped to a single Page.
   */
  async getHubSummary(dto: InsightRangeDto) {
    const range = this.resolveRange(dto);
    const totals = await this.prisma.pageInsightDaily.aggregate({
      where: {
        page: { isActive: true, linkStatus: 'LINKED' },
        date: { gte: range.from, lte: range.to },
      },
      _sum: { comments: true },
    });
    return { totals: { comments: totals._sum.comments ?? 0 } };
  }

  async getPlatformOverview(dto: InsightRangeDto, allowedPageIds?: string[]) {
    const range = this.resolveRange(dto);

    const activePages = await this.prisma.facebookPage.findMany({
      where: {
        isActive: true,
        linkStatus: 'LINKED',
        ...(allowedPageIds === undefined ? {} : { id: { in: allowedPageIds } }),
      },
      select: { id: true, pageId: true, pageName: true, avatarUrl: true },
    });
    const pageIds = activePages.map((page) => page.id);
    const pageById = new Map(activePages.map((page) => [page.id, page]));

    if (pageIds.length === 0) {
      return {
        range: { from: formatDate(range.from), to: formatDate(range.to) },
        totals: {
          posts: 0,
          comments: 0,
          reactions: 0,
          shares: 0,
          newConversations: 0,
          reach: 0,
          engagements: 0,
        },
        daily: eachDay(range.from, range.to).map((date) => ({
          date: formatDate(date),
          posts: 0,
          comments: 0,
          shares: 0,
          newConversations: 0,
        })),
        topPages: [],
        recentPosts: [],
      };
    }

    const [dailyRows, posts] = await Promise.all([
      this.prisma.pageInsightDaily.findMany({
        where: {
          pageId: { in: pageIds },
          date: { gte: range.from, lte: range.to },
        },
        select: {
          pageId: true,
          date: true,
          comments: true,
          reactions: true,
          shares: true,
          newConversations: true,
          reach: true,
          engagements: true,
        },
      }),
      this.prisma.pagePostInsight.findMany({
        where: {
          pageId: { in: pageIds },
          publishedAt: { gte: range.from, lt: addDays(range.to, 1) },
        },
        select: {
          postId: true,
          pageId: true,
          message: true,
          permalink: true,
          publishedAt: true,
          reach: true,
          engagements: true,
          comments: true,
          reactions: true,
          shares: true,
          mediaType: true,
          imageUrls: true,
          videoUrl: true,
        },
        orderBy: { publishedAt: 'desc' },
      }),
    ]);

    const totals = {
      posts: posts.length,
      comments: dailyRows.reduce((sum, row) => sum + row.comments, 0),
      reactions: dailyRows.reduce((sum, row) => sum + row.reactions, 0),
      shares: dailyRows.reduce((sum, row) => sum + row.shares, 0),
      newConversations: dailyRows.reduce(
        (sum, row) => sum + row.newConversations,
        0,
      ),
      reach: dailyRows.reduce((sum, row) => sum + row.reach, 0),
      engagements: dailyRows.reduce((sum, row) => sum + row.engagements, 0),
    };

    const dailyByDate = new Map(
      eachDay(range.from, range.to).map((date) => [
        formatDate(date),
        {
          date: formatDate(date),
          posts: 0,
          comments: 0,
          reactions: 0,
          shares: 0,
          newConversations: 0,
          reach: 0,
          engagements: 0,
        },
      ]),
    );
    for (const row of dailyRows) {
      const bucket = dailyByDate.get(formatDate(toUtcDate(row.date)));
      if (bucket) {
        bucket.comments += row.comments;
        bucket.reactions += row.reactions;
        bucket.shares += row.shares;
        bucket.newConversations += row.newConversations;
        bucket.reach += row.reach;
        bucket.engagements += row.engagements;
      }
    }
    const postReachByDate = new Map<string, number>();
    const postEngByDate = new Map<string, number>();
    for (const post of posts) {
      const key = formatDate(toUtcDate(post.publishedAt));
      const bucket = dailyByDate.get(key);
      if (bucket) {
        bucket.posts += 1;
        if (post.reach > 0) {
          postReachByDate.set(key, (postReachByDate.get(key) ?? 0) + post.reach);
        }
        if (post.engagements > 0) {
          postEngByDate.set(
            key,
            (postEngByDate.get(key) ?? 0) + post.engagements,
          );
        }
      }
    }
    for (const [key, bucket] of dailyByDate.entries()) {
      if (bucket.reach === 0) bucket.reach = postReachByDate.get(key) ?? 0;
      if (bucket.engagements === 0) {
        bucket.engagements = postEngByDate.get(key) ?? 0;
      }
    }

    const postsByPage = new Map<string, number>();
    const commentsByPage = new Map<string, number>();
    const sharesByPage = new Map<string, number>();
    const newConversationsByPage = new Map<string, number>();
    for (const post of posts) {
      postsByPage.set(post.pageId, (postsByPage.get(post.pageId) ?? 0) + 1);
    }
    for (const row of dailyRows) {
      commentsByPage.set(
        row.pageId,
        (commentsByPage.get(row.pageId) ?? 0) + row.comments,
      );
      sharesByPage.set(
        row.pageId,
        (sharesByPage.get(row.pageId) ?? 0) + row.shares,
      );
      newConversationsByPage.set(
        row.pageId,
        (newConversationsByPage.get(row.pageId) ?? 0) + row.newConversations,
      );
    }

    // Every metric a tab on the homepage's leaderboard could sort by, so the
    // frontend can switch tabs without another round trip.
    const topPages = activePages
      .map((page) => ({
        pageId: page.pageId,
        pageName: page.pageName,
        avatarUrl: page.avatarUrl,
        posts: postsByPage.get(page.id) ?? 0,
        comments: commentsByPage.get(page.id) ?? 0,
        shares: sharesByPage.get(page.id) ?? 0,
        newConversations: newConversationsByPage.get(page.id) ?? 0,
      }))
      .filter(
        (page) =>
          page.posts > 0 ||
          page.comments > 0 ||
          page.shares > 0 ||
          page.newConversations > 0,
      )
      .sort(
        (a, b) =>
          b.posts +
          b.comments +
          b.shares +
          b.newConversations -
          (a.posts + a.comments + a.shares + a.newConversations),
      )
      .slice(0, 8);

    const recentPosts = posts.slice(0, 8).map((post) => {
      const imageUrls = Array.isArray(post.imageUrls)
        ? (post.imageUrls as unknown[]).filter(
            (url): url is string => typeof url === 'string',
          )
        : [];

      return {
        postId: post.postId,
        pageId: pageById.get(post.pageId)?.pageId ?? post.pageId,
        pageName: pageById.get(post.pageId)?.pageName ?? '',
        message: post.message,
        permalink: post.permalink,
        publishedAt: post.publishedAt,
        reach: post.reach,
        engagements: post.engagements,
        comments: post.comments,
        reactions: post.reactions,
        shares: post.shares,
        mediaType: post.mediaType,
        // The post's own photo if it has one; a video attachment has no
        // still frame on hand, so its `videoUrl` (the attachment permalink)
        // is the next best visual the UI can link out to.
        thumbnailUrl: imageUrls[0] ?? null,
        videoUrl: post.videoUrl,
      };
    });

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      totals,
      daily: Array.from(dailyByDate.values()),
      topPages,
      recentPosts,
    };
  }

  /**
   * The live KPI catalog. The frontend renders its KPI cards from this rather
   * than carrying its own copy of the metric list.
   */
  describeMetrics() {
    return {
      engagementRateBasis: this.configService.get<string>(
        'insights.engagementRateBasis',
      ),
      unsupportedMetrics: this.registry.unsupportedMetrics(),
      kpis: this.registry.all().map((definition) => ({
        key: definition.key,
        label: definition.label,
        group: definition.group,
        level: definition.level,
        unit: definition.unit ?? null,
        column: definition.column ?? null,
        disabled: definition.disabled ?? false,
        graphMetrics: definition.sources.map((source) => source.metric),
      })),
    };
  }

  // -----------------------------------------------------------------------
  // Overview
  // -----------------------------------------------------------------------

  /**
   * KPI totals for the range plus the same totals for the preceding range of
   * equal length, so the caller gets period-over-period change for free.
   */
  async getOverview(
    pageId: string,
    dto: InsightRangeDto,
    allowedPageIds?: string[],
  ) {
    const page = await this.findPageOrThrow(pageId, allowedPageIds);
    const range = this.resolveRange(dto);
    const previous: InsightsRange = {
      from: addDays(range.from, -range.days),
      to: addDays(range.from, -1),
      days: range.days,
    };

    const [current, prior, ads, priorAds, followers] = await Promise.all([
      this.aggregateDaily(page.id, range),
      this.aggregateDaily(page.id, previous),
      this.aggregateAds(page.id, range),
      this.aggregateAds(page.id, previous),
      this.latestFollowerCount(page.id, range),
    ]);

    const totals = { ...current, ...ads, totalFollowers: followers };
    const previousTotals = { ...prior, ...priorAds };

    return {
      page: { id: page.id, pageId: page.pageId, pageName: page.pageName },
      range: {
        from: formatDate(range.from),
        to: formatDate(range.to),
        days: range.days,
      },
      reachBreakdown: this.describeReachBreakdown(totals),
      previousRange: {
        from: formatDate(previous.from),
        to: formatDate(previous.to),
      },
      engagementRateBasis: this.configService.get<string>(
        'insights.engagementRateBasis',
      ),
      totals,
      previousTotals,
      change: this.buildChange(totals, previousTotals),
    };
  }

  /**
   * Says whether Reach can be split into organic / paid / viral, and why not
   * when it cannot.
   *
   * Reach is "distinct people who saw the content at least once", so the three
   * parts are *not* additive even in principle — one person reached both
   * organically and by an ad is one unique person, counted once in the total
   * but present in two components, so the parts sum to more than the total.
   * That is before the bigger problem: Facebook retired every component
   * metric (`page_impressions_organic_unique`, `_paid_unique`,
   * `_viral_unique` and the `page_posts_impressions_*_unique` variants), so
   * they are not measured at all right now and read 0.
   *
   * Rather than let a UI add three zeros and compare them to a non-zero
   * total, this reports `available: false` with the reason, the live metric
   * actually behind the total, and the one component that IS still obtainable
   * (paid reach, from the Ads API).
   */
  private describeReachBreakdown(totals: Record<string, number | null>) {
    const components = ['reachOrganic', 'reachPaid', 'reachViral'] as const;
    const dead = this.registry
      .all()
      .filter(
        (definition) =>
          definition.level === 'page' &&
          (components as readonly string[]).includes(definition.key) &&
          definition.sources.every((source) =>
            this.registry.isUnsupportedAnywhere(source.metric),
          ),
      )
      .map((definition) => definition.key);

    const reachDefinition = this.registry
      .all()
      .find(
        (definition) =>
          definition.level === 'page' && definition.key === 'reach',
      );
    const totalMetric = reachDefinition?.sources.find(
      (source) => !this.registry.isUnsupportedAnywhere(source.metric),
    )?.metric;

    return {
      available: dead.length === 0,
      /// Even when every component is measured, these do not add up to
      /// `reach`: the same person can be reached organically and by an ad.
      additive: false,
      total: totals.reach ?? 0,
      totalMetric: totalMetric ?? null,
      components: Object.fromEntries(
        components.map((key) => [
          key,
          {
            value: totals[key] ?? 0,
            measured: !dead.includes(key),
          },
        ]),
      ),
      /// Real paid reach, from the Ads API rather than Page Insights.
      paidReachFromAds: totals.adReach ?? 0,
      reason: dead.length
        ? `Facebook đã khai tử các metric thành phần (${dead.join(', ')}), ` +
          'nên hiện không đo được tách theo organic/paid/viral. Tổng Reach ' +
          `lấy từ "${totalMetric ?? 'không có metric nào'}". Reach trả phí ` +
          'thật lấy riêng từ Ads API (adReach).'
        : null,
    };
  }

  /** Day-by-day rows for charting. */
  async getDaily(pageId: string, dto: InsightRangeDto) {
    const page = await this.findPageOrThrow(pageId);
    const range = this.resolveRange(dto);

    const rows = await this.prisma.pageInsightDaily.findMany({
      where: { pageId: page.id, date: { gte: range.from, lte: range.to } },
      orderBy: { date: 'asc' },
    });

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      series: rows.map((row) => ({ ...row, date: formatDate(row.date) })),
    };
  }

  // -----------------------------------------------------------------------
  // Leaderboards
  // -----------------------------------------------------------------------

  /** "Bảng xếp hạng Top bài viết chung". */
  async getTopPosts(
    pageId: string,
    dto: ListTopPostsDto,
    allowedPageIds?: string[],
  ) {
    const page = await this.findPageOrThrow(pageId, allowedPageIds);
    const range = this.resolveRange(dto);
    const sortBy = this.assertSortable(
      dto.sortBy ?? 'engagements',
      POST_COLUMNS,
    );

    const posts = await this.prisma.pagePostInsight.findMany({
      where: {
        pageId: page.id,
        publishedAt: { gte: range.from, lt: addDays(range.to, 1) },
      },
      orderBy: { [sortBy]: dto.order ?? 'desc' },
      take: dto.limit ?? 20,
    });

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      sortBy,
      order: dto.order ?? 'desc',
      posts: posts.map((post, index) => ({ rank: index + 1, ...post })),
    };
  }

  /**
   * Posts across EVERY connected page, newest-first by default — backs the
   * `channels/posts` directory. Unlike `getTopPosts`, this reads straight
   * from the already-synced `page_post_insights` table (no pageId filter),
   * so it never calls the Graph API: posts, their media links and reach /
   * view / comment counts all come from the regular sync pipeline.
   */
  async listAllPosts(dto: ListAllPostsDto) {
    // Unlike the KPI leaderboards, this directory defaults to EVERY synced
    // post, not the trailing 28 days — a date filter only applies when the
    // caller actually asks for one.
    const range = dto.from || dto.to ? this.resolveRange(dto) : null;
    const sortBy = this.assertSortable(
      dto.sortBy ?? 'publishedAt',
      POST_COLUMNS,
    );
    const order = dto.order ?? 'desc';
    const pageSize = dto.pageSize ?? 20;
    const page = dto.page ?? 1;

    const where: Prisma.PagePostInsightWhereInput = {
      ...(range
        ? { publishedAt: { gte: range.from, lt: addDays(range.to, 1) } }
        : {}),
      page: { isActive: true },
    };

    const [posts, total, totals] = await Promise.all([
      this.prisma.pagePostInsight.findMany({
        where,
        include: {
          page: { select: { pageId: true, pageName: true, avatarUrl: true } },
        },
        orderBy: { [sortBy]: order },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.pagePostInsight.count({ where }),
      // Summed over EVERY post matching the filter, not just the page on
      // the wire — the directory paginates in chunks of up to 500, but the
      // stat cards above it must show the true total regardless of how much
      // has been paged in on the client.
      this.prisma.pagePostInsight.aggregate({
        where,
        _sum: {
          reach: true,
          impressions: true,
          reactions: true,
          comments: true,
          shares: true,
          engagements: true,
        },
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      range: range
        ? { from: formatDate(range.from), to: formatDate(range.to) }
        : null,
      sortBy,
      order,
      posts,
      paging: {
        page,
        pageSize,
        totalPosts: total,
        totalPages,
        hasPrevious: page > 1,
        hasNext: page < totalPages,
      },
      summary: {
        totalPosts: total,
        reach: totals._sum.reach ?? 0,
        impressions: totals._sum.impressions ?? 0,
        reactions: totals._sum.reactions ?? 0,
        comments: totals._sum.comments ?? 0,
        shares: totals._sum.shares ?? 0,
        engagements: totals._sum.engagements ?? 0,
      },
    };
  }

  /** "Lượt view & giữ chân video". */
  async getVideos(pageId: string, dto: ListVideosDto) {
    const page = await this.findPageOrThrow(pageId);
    const range = this.resolveRange(dto);
    const sortBy = this.assertSortable(dto.sortBy ?? 'views', VIDEO_COLUMNS);

    const videos = await this.prisma.pageVideoInsight.findMany({
      where: {
        pageId: page.id,
        publishedAt: { gte: range.from, lt: addDays(range.to, 1) },
      },
      orderBy: { [sortBy]: dto.order ?? 'desc' },
      take: dto.limit ?? 20,
    });

    const totals = videos.reduce(
      (accumulator, video) => ({
        views: accumulator.views + video.views,
        viewsComplete: accumulator.viewsComplete + video.viewsComplete,
        viewTimeSec: accumulator.viewTimeSec + video.viewTimeSec,
      }),
      { views: 0, viewsComplete: 0, viewTimeSec: 0 },
    );

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      sortBy,
      totals: {
        ...totals,
        avgWatchSec: safeRatio(totals.viewTimeSec, totals.views),
        completionRate: safeRatio(totals.viewsComplete, totals.views),
      },
      videos: videos.map((video, index) => ({ rank: index + 1, ...video })),
    };
  }

  // -----------------------------------------------------------------------
  // Focused breakdowns
  // -----------------------------------------------------------------------

  /** "Cảm xúc tiêu cực (ẩn bài, report...)" totalled by feedback type. */
  async getNegativeFeedback(pageId: string, dto: InsightRangeDto) {
    const page = await this.findPageOrThrow(pageId);
    const range = this.resolveRange(dto);

    const rows = await this.prisma.pageInsightDaily.findMany({
      where: { pageId: page.id, date: { gte: range.from, lte: range.to } },
      select: {
        date: true,
        negativeFeedback: true,
        negativeFeedbackUnique: true,
        negativeFeedbackByType: true,
        impressions: true,
        reach: true,
      },
      orderBy: { date: 'asc' },
    });

    const byType: Record<string, number> = {};
    let total = 0;
    let unique = 0;
    // Reach is a unique-people count — summing daily values would
    // double-count anyone reached on more than one day. The busiest day in
    // range is the best honest stand-in; see MAX_INSTEAD_OF_SUM_DAILY_COLUMNS.
    let reach = 0;

    for (const row of rows) {
      total += row.negativeFeedback;
      unique += row.negativeFeedbackUnique;
      reach = Math.max(reach, row.reach);
      const breakdown = row.negativeFeedbackByType as Record<
        string,
        number
      > | null;
      for (const [type, value] of Object.entries(breakdown ?? {})) {
        byType[type] = (byType[type] ?? 0) + Number(value || 0);
      }
    }

    const worstPosts = await this.prisma.pagePostInsight.findMany({
      where: {
        pageId: page.id,
        publishedAt: { gte: range.from, lt: addDays(range.to, 1) },
        negativeFeedback: { gt: 0 },
      },
      orderBy: { negativeFeedback: 'desc' },
      take: 10,
      select: {
        postId: true,
        message: true,
        permalink: true,
        publishedAt: true,
        reach: true,
        negativeFeedback: true,
        negativeFeedbackUnique: true,
        negativeFeedbackByType: true,
      },
    });

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      totals: {
        negativeFeedback: total,
        negativeFeedbackUnique: unique,
        // How many of the people reached reacted negatively.
        negativeFeedbackRate: safeRatio(unique, reach),
        byType,
      },
      series: rows.map((row) => ({ ...row, date: formatDate(row.date) })),
      worstPosts,
    };
  }

  /** "Chi phí: CPC, Cost per message". */
  async getAds(pageId: string, dto: InsightRangeDto) {
    const page = await this.findPageOrThrow(pageId);
    const range = this.resolveRange(dto);

    const rows = await this.prisma.pageAdsInsight.findMany({
      where: { pageId: page.id, date: { gte: range.from, lte: range.to } },
      orderBy: [{ date: 'asc' }, { adAccountId: 'asc' }],
    });

    return {
      enabled: this.configService.get<boolean>('insights.adsEnabled'),
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      totals: await this.aggregateAds(page.id, range),
      currency: rows[0]?.currency ?? null,
      series: rows.map((row) => ({ ...row, date: formatDate(row.date) })),
    };
  }

  /**
   * The raw metric layer. Lets a caller chart a Graph metric that has no KPI
   * (or no column) yet, without waiting for a backend change.
   */
  async getRawMetrics(pageId: string, dto: ListRawMetricsDto) {
    const page = await this.findPageOrThrow(pageId);
    const range = this.resolveRange(dto);

    const rows = await this.prisma.pageInsightMetric.findMany({
      where: {
        pageId: page.id,
        endTime: { gte: range.from, lte: range.to },
        ...(dto.metric ? { metric: { in: dto.metric.split(',') } } : {}),
        ...(dto.period ? { period: dto.period } : {}),
      },
      orderBy: [{ metric: 'asc' }, { endTime: 'asc' }],
      take: dto.limit ?? 2000,
    });

    return {
      range: { from: formatDate(range.from), to: formatDate(range.to) },
      count: rows.length,
      datapoints: rows.map((row) => ({
        metric: row.metric,
        period: row.period,
        date: formatDate(row.endTime),
        value: row.value,
        breakdown: row.breakdown,
      })),
    };
  }

  /** Recent sync runs — what the dashboard shows as "last updated". */
  async getSyncLogs(pageId: string, limit = 20) {
    const page = await this.findPageOrThrow(pageId);

    return this.prisma.insightSyncLog.findMany({
      where: { pageId: page.id },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  // -----------------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------------

  /**
   * A Page is a shared resource: once it exists (i.e. it has been connected
   * and synced by anyone), any authenticated user with access to the app can
   * view its data. Ownership of the underlying Facebook connection no longer
   * gates visibility — only existence of the page does.
   */
  async findPageOrThrow(
    pageId: string,
    allowedPageIds?: string[],
  ): Promise<FacebookPage> {
    // Accept either our row id or the Facebook page id, so callers that only
    // know the Facebook id do not have to look it up first.
    const page = await this.prisma.facebookPage.findFirst({
      where: {
        OR: [{ id: pageId }, { pageId }],
        ...(allowedPageIds === undefined ? {} : { id: { in: allowedPageIds } }),
      },
    });
    if (!page) {
      throw new NotFoundException(
        I18nContext.current()!.t('insights.pageNotFound'),
      );
    }
    return page;
  }

  /** Marks a page's one-time full history pull as done, so the cron's initial pass skips it. */
  async markInitialSynced(pageId: string): Promise<void> {
    await this.prisma.facebookPage.update({
      where: { id: pageId },
      data: { initialSyncedAt: new Date() },
    });
  }

  /** Defaults to the trailing 28 days — Facebook's own default window. */
  resolveRange(dto: InsightRangeDto): InsightsRange {
    const to = dto.to ? toUtcDate(dto.to) : toUtcDate(new Date());
    const from = dto.from ? toUtcDate(dto.from) : addDays(to, -27);

    if (from > to) {
      throw new BadRequestException(
        I18nContext.current()!.t('insights.fromAfterTo'),
      );
    }

    return { from, to, days: daysBetween(from, to) + 1 };
  }

  /**
   * Sums every additive Int column of `page_insight_daily` and recomputes the
   * ratios from those sums (averaging daily rates would weight a quiet day
   * the same as a busy one). The column list comes from the Prisma schema, so
   * a new KPI column is aggregated without touching this method.
   */
  private async aggregateDaily(pageId: string, range: InsightsRange) {
    const summableFields = [...DAILY_COLUMNS.entries()]
      .filter(
        ([name, kind]) =>
          kind === 'Int' &&
          !NON_ADDITIVE_DAILY_COLUMNS.has(name) &&
          !MAX_INSTEAD_OF_SUM_DAILY_COLUMNS.has(name),
      )
      .map(([name]) => name);
    const maxFields = [...DAILY_COLUMNS.entries()]
      .filter(
        ([name, kind]) =>
          kind === 'Int' && MAX_INSTEAD_OF_SUM_DAILY_COLUMNS.has(name),
      )
      .map(([name]) => name);
    const fields = [...summableFields, ...maxFields];

    const aggregate = await this.prisma.pageInsightDaily.aggregate({
      where: { pageId, date: { gte: range.from, lte: range.to } },
      // Built from the schema above; Prisma's generated type expects a
      // literal object, hence the cast.
      _sum: Object.fromEntries(
        summableFields.map((field) => [field, true]),
      ) as Prisma.PageInsightDailyAvgAggregateInputType,
      _max: Object.fromEntries(
        maxFields.map((field) => [field, true]),
      ) as Prisma.PageInsightDailyAvgAggregateInputType,
    });

    const sums = (aggregate._sum ?? {}) as Record<string, number | null>;
    const maxes = (aggregate._max ?? {}) as Record<string, number | null>;
    const number = (key: string) => Number(sums[key] ?? maxes[key] ?? 0);

    const basis = this.configService.get<string>(
      'insights.engagementRateBasis',
      'reach',
    );
    const engagementDenominator =
      basis === 'impressions' ? number('impressions') : number('reach');

    return {
      ...Object.fromEntries(fields.map((field) => [field, number(field)])),
      netFollowerGrowth: number('followsUnique') - number('unfollows'),
      engagementRate: safeRatio(number('engagements'), engagementDenominator),
      ctr: safeRatio(number('linkClicks'), number('impressions')),
      avgVideoWatchSec: safeRatio(
        number('videoViewTimeSec'),
        number('videoViews'),
      ),
      negativeFeedbackRate: safeRatio(
        number('negativeFeedbackUnique'),
        number('reach'),
      ),
    } as Record<string, number>;
  }

  private async aggregateAds(pageId: string, range: InsightsRange) {
    const aggregate = await this.prisma.pageAdsInsight.aggregate({
      where: { pageId, date: { gte: range.from, lte: range.to } },
      _sum: {
        spend: true,
        impressions: true,
        reach: true,
        clicks: true,
        linkClicks: true,
        messagingConversationsStarted: true,
      },
    });

    const spend = aggregate._sum.spend ?? 0;
    const clicks = aggregate._sum.clicks ?? 0;
    const linkClicks = aggregate._sum.linkClicks ?? 0;
    const impressions = aggregate._sum.impressions ?? 0;
    const messages = aggregate._sum.messagingConversationsStarted ?? 0;

    return {
      adSpend: spend,
      adImpressions: impressions,
      adReach: aggregate._sum.reach ?? 0,
      adClicks: clicks,
      adLinkClicks: linkClicks,
      cpc: safeRatio(spend, linkClicks || clicks),
      cpm: safeRatio(spend * 1000, impressions),
      adCtr: safeRatio(linkClicks || clicks, impressions),
      messagingConversationsStarted: messages,
      costPerMessage: safeRatio(spend, messages),
    };
  }

  /** The lifetime follower snapshot from the most recent day in range. */
  private async latestFollowerCount(
    pageId: string,
    range: InsightsRange,
  ): Promise<number | null> {
    const row = await this.prisma.pageInsightDaily.findFirst({
      where: {
        pageId,
        date: { gte: range.from, lte: range.to },
        totalFollowers: { not: null },
      },
      orderBy: { date: 'desc' },
      select: { totalFollowers: true },
    });
    return row?.totalFollowers ?? null;
  }

  private buildChange(
    current: Record<string, unknown>,
    previous: Record<string, unknown>,
  ) {
    const change: Record<
      string,
      { current: number; previous: number; diff: number; changeRate: number }
    > = {};

    for (const [key, value] of Object.entries(current)) {
      if (typeof value !== 'number') {
        continue;
      }
      const before = Number(previous[key] ?? 0);
      change[key] = {
        current: value,
        previous: before,
        diff: value - before,
        changeRate: safeRatio(value - before, Math.abs(before)),
      };
    }

    return change;
  }

  /**
   * Guards `orderBy`: the column has to exist on the target table. Checked
   * against the Prisma schema instead of a hand-maintained allowlist, so a
   * new column is sortable at once and an unknown one is a 400, never a
   * malformed query.
   */
  private assertSortable(column: string, schema: Map<string, unknown>): string {
    if (!schema.has(column)) {
      throw new BadRequestException(
        I18nContext.current()!.t('insights.cannotSortByColumn', {
          args: { column: column, allowed: [...schema.keys()].join(', ') },
        }),
      );
    }
    return column;
  }
}
