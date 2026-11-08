import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FacebookPage,
  InsightSyncScope,
  InsightSyncStatus,
  PageLinkStatus,
  Prisma,
} from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookInvalidMetricException } from '../fb-graph/fb-graph.exceptions';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import { InsightsMetricRegistry } from './insights-metric.registry';
import {
  coerceForColumn,
  DAILY_COLUMNS,
  POST_COLUMNS,
  VIDEO_COLUMNS,
  type ColumnKind,
} from './insights-schema';
import { FbInsightEntry, KpiDefinition } from './insights.types';
import {
  addDays,
  eachDay,
  extractPostMedia,
  formatDate,
  insightDateFromEndTime,
  mapWithConcurrency,
  safeRatio,
  splitRange,
  toNumber,
  toUnixSeconds,
  toUtcDate,
} from './insights.util';

/** One resolved Graph datapoint: a number, or a breakdown object, or both. */
interface Datapoint {
  value: number;
  breakdown?: Record<string, number>;
}

export interface SyncScopeResult {
  scope: InsightSyncScope;
  status: InsightSyncStatus;
  recordsWritten: number;
  skippedMetrics: string[];
  message?: string;
}

export interface PageSyncResult {
  pageId: string;
  pageName: string;
  since: string;
  until: string;
  scopes: SyncScopeResult[];
}

/**
 * Pulls Page Insights from the Graph API into the reporting tables.
 *
 * Nothing here names a Graph metric: the metric names all come from
 * InsightsMetricRegistry, and a name Facebook rejects is isolated (by
 * bisecting the batch) and skipped for the rest of the day instead of taking
 * the whole sync down with it.
 */
@Injectable()
export class InsightsSyncService {
  private readonly logger = new Logger(InsightsSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fbGraph: FbGraphService,
    private readonly registry: InsightsMetricRegistry,
    private readonly configService: ConfigService,
    private readonly tokenEncryption: TokenEncryptionService,
  ) {}

  // -----------------------------------------------------------------------
  // Entry points
  // -----------------------------------------------------------------------

  /**
   * Syncs every active page. Used by the cron jobs; `pageIds` narrows it to a
   * manual run.
   */
  async syncPages(options: {
    scopes: InsightSyncScope[];
    since: Date;
    until: Date;
    pageIds?: string[];
  }): Promise<PageSyncResult[]> {
    const pages = await this.prisma.facebookPage.findMany({
      where: {
        isActive: true,
        // A page Facebook listed without a token cannot be synced at all;
        // it is surfaced to the user as "chưa liên kết" instead.
        linkStatus: PageLinkStatus.LINKED,
        pageAccessToken: { not: null },
        ...(options.pageIds?.length ? { id: { in: options.pageIds } } : {}),
      },
    });

    if (pages.length === 0) {
      this.logger.warn('Insights sync found no active pages to process');
      return [];
    }

    const concurrency = this.configService.get<number>(
      'insights.concurrency',
      3,
    );

    return mapWithConcurrency(pages, concurrency, (page) =>
      this.syncPage(page, options.scopes, options.since, options.until),
    );
  }

  /** Syncs the requested scopes for one page. Never throws. */
  async syncPage(
    page: FacebookPage,
    scopes: InsightSyncScope[],
    since: Date,
    until: Date,
  ): Promise<PageSyncResult> {
    if (!page.pageAccessToken) {
      // Reachable when syncPage is called directly (e.g. the manual sync
      // endpoint) for a page that was listed without a token.
      const message =
        'Page chưa liên kết: Facebook không cấp Page access token cho Page ' +
        'này, nên không thể đồng bộ.';
      this.logger.warn(`${message} (page ${page.pageId})`);
      return {
        pageId: page.id,
        pageName: page.pageName,
        since: formatDate(since),
        until: formatDate(until),
        scopes: scopes.map((scope) => ({
          scope,
          status: InsightSyncStatus.FAILED,
          recordsWritten: 0,
          skippedMetrics: [],
          message,
        })),
      };
    }

    const accessToken = this.tokenEncryption.decrypt(page.pageAccessToken);
    const results: SyncScopeResult[] = [];

    // DAILY must run before POSTS: the post roll-up writes link clicks and
    // CTR onto the daily rows the daily pass creates.
    const ordered = (
      [
        InsightSyncScope.DAILY,
        InsightSyncScope.POSTS,
        InsightSyncScope.VIDEOS,
        InsightSyncScope.CONVERSATIONS,
      ] as InsightSyncScope[]
    ).filter((scope) => scopes.includes(scope));

    for (const scope of ordered) {
      const startedAt = new Date();
      let result: SyncScopeResult;

      try {
        result = await this.runScope(page, accessToken, scope, since, until);
      } catch (error) {
        result = {
          scope,
          status: InsightSyncStatus.FAILED,
          recordsWritten: 0,
          skippedMetrics: [],
          message: (error as Error).message,
        };
        this.logger.error(
          `Insights sync ${scope} failed for page ${page.pageId}: ${
            (error as Error).message
          }`,
        );
      }

      await this.writeSyncLog(page.id, since, until, startedAt, result);
      results.push(result);
    }

    return {
      pageId: page.id,
      pageName: page.pageName,
      since: formatDate(since),
      until: formatDate(until),
      scopes: results,
    };
  }

  private runScope(
    page: FacebookPage,
    accessToken: string,
    scope: InsightSyncScope,
    since: Date,
    until: Date,
  ): Promise<SyncScopeResult> {
    switch (scope) {
      case InsightSyncScope.DAILY:
        return this.syncDaily(page, accessToken, since, until);
      case InsightSyncScope.POSTS:
        return this.syncPosts(page, accessToken, since, until);
      case InsightSyncScope.VIDEOS:
        return this.syncVideos(page, accessToken, since, until);
      case InsightSyncScope.CONVERSATIONS:
        return this.syncConversations(page, accessToken, since, until);
      default:
        return Promise.resolve({
          scope,
          status: InsightSyncStatus.SUCCESS,
          recordsWritten: 0,
          skippedMetrics: [],
          message: 'Scope handled by InsightsAdsService',
        });
    }
  }

  // -----------------------------------------------------------------------
  // DAILY — page-level time series
  // -----------------------------------------------------------------------

  private async syncDaily(
    page: FacebookPage,
    accessToken: string,
    since: Date,
    until: Date,
  ): Promise<SyncScopeResult> {
    const skipped = new Set<string>();
    const maxRangeDays = this.configService.get<number>(
      'insights.maxRangeDays',
      90,
    );
    const shiftDays = this.configService.get<number>(
      'insights.endTimeShiftDays',
      1,
    );

    // date (ISO) -> metric -> datapoint
    const byDate = new Map<string, Map<string, Datapoint>>();
    // Keyed by the raw table's unique tuple, so one datapoint is written once
    // even though the request windows deliberately overlap (and Facebook can
    // repeat a metric inside a single response). A plain array here produced
    // duplicate inserts and tripped the unique constraint.
    const rawRows = new Map<string, Prisma.PageInsightMetricCreateManyInput>();

    for (const [period, metrics] of this.registry.metricsByPeriod(
      'page',
      page.id,
    )) {
      for (const window of splitRange(since, until, maxRangeDays)) {
        const entries = await this.fetchResilient(
          metrics,
          skipped,
          page.id,
          (batch) =>
            this.fbGraph.getPageInsights(page.pageId, accessToken, {
              metrics: batch,
              period,
              since: toUnixSeconds(window.since),
              // `until` is exclusive for a day period: ask for the day after
              // so the last requested day is actually returned.
              until: toUnixSeconds(addDays(window.until, 2)),
            }),
        );

        for (const entry of entries) {
          for (const datapoint of entry.values ?? []) {
            if (!datapoint.end_time) {
              continue;
            }
            const date =
              period === 'day'
                ? insightDateFromEndTime(datapoint.end_time, shiftDays)
                : toUtcDate(datapoint.end_time);
            if (date < toUtcDate(since) || date > toUtcDate(until)) {
              continue;
            }

            const resolved = this.toDatapoint(datapoint.value);
            const key = formatDate(date);
            const metrics = byDate.get(key) ?? new Map<string, Datapoint>();
            metrics.set(entry.name, resolved);
            byDate.set(key, metrics);

            rawRows.set(`${entry.name}|${period}|${key}`, {
              pageId: page.id,
              metric: entry.name,
              period:
                period as Prisma.PageInsightMetricCreateManyInput['period'],
              endTime: date,
              value: resolved.value,
              breakdown: this.toJson(resolved.breakdown),
            });
          }
        }
      }
    }

    await this.persistRawMetrics([...rawRows.values()]);
    await this.syncFollowersCount(page, accessToken, until);

    const definitions = this.registry.forLevel('page');
    let recordsWritten = 0;

    for (const [date, metrics] of byDate) {
      const { columns, extras } = this.resolveKpis(
        definitions,
        metrics,
        DAILY_COLUMNS,
        page.id,
      );
      const data = this.withDerivedDailyFields(columns);

      await this.prisma.pageInsightDaily.upsert({
        where: { pageId_date: { pageId: page.id, date: new Date(date) } },
        create: {
          pageId: page.id,
          date: new Date(date),
          ...data,
          extras: this.toJson(extras),
        },
        update: {
          ...data,
          extras: this.toJson(extras),
        },
      });
      recordsWritten += 1;
    }

    return {
      scope: InsightSyncScope.DAILY,
      status: skipped.size
        ? InsightSyncStatus.PARTIAL
        : InsightSyncStatus.SUCCESS,
      recordsWritten,
      skippedMetrics: [...skipped],
    };
  }

  /**
   * `totalFollowers` used to come from the `page_fans`/`page_follows` Page
   * Insights metrics, which Facebook has since retired — the sync's main
   * metrics loop now never writes a value for them, so the dashboard was
   * left showing whatever follower count it last captured before that.
   *
   * `followers_count` on the Page node itself is what replaced them, but it
   * has no history, only a current value — so it is written onto the latest
   * day's row directly, independently of the metrics loop above, instead of
   * going through the KPI catalog like a normal Insights-sourced column.
   */
  private async syncFollowersCount(
    page: FacebookPage,
    accessToken: string,
    until: Date,
  ): Promise<void> {
    let followersCount: number | null;
    try {
      followersCount = await this.fbGraph.getPageFollowersCount(
        page.pageId,
        accessToken,
        page.id,
      );
    } catch (error) {
      this.logger.warn(
        `Could not fetch followers_count for page ${page.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    if (followersCount === null) {
      return;
    }

    const date = toUtcDate(until);
    await this.prisma.pageInsightDaily.upsert({
      where: { pageId_date: { pageId: page.id, date } },
      create: { pageId: page.id, date, totalFollowers: followersCount },
      update: { totalFollowers: followersCount },
    });
  }

  /**
   * Fields the Graph API does not report and we compute ourselves: real
   * follower growth and the engagement rate (whose denominator is
   * configurable, and recorded alongside the value so a stored rate is never
   * ambiguous).
   */
  private withDerivedDailyFields(
    columns: Record<string, unknown>,
  ): Record<string, unknown> {
    const basis = this.configService.get<string>(
      'insights.engagementRateBasis',
      'reach',
    );
    const number = (key: string) => toNumber(columns[key] ?? 0);

    const followsUnique = number('followsUnique') || number('followsGross');
    const denominator =
      basis === 'impressions'
        ? number('impressions')
        : basis === 'followers'
          ? number('totalFollowers')
          : number('reach');

    return {
      ...columns,
      netFollowerGrowth: followsUnique - number('unfollows'),
      engagementRate: safeRatio(number('engagements'), denominator),
      engagementRateBasis: basis,
    };
  }

  // -----------------------------------------------------------------------
  // POSTS — the "top posts" leaderboard
  // -----------------------------------------------------------------------

  private async syncPosts(
    page: FacebookPage,
    accessToken: string,
    since: Date,
    until: Date,
  ): Promise<SyncScopeResult> {
    const skipped = new Set<string>();
    const limit = this.configService.get<number>('insights.postsPerSync', 100);

    const posts = await this.fbGraph.getPagePosts(page.pageId, accessToken, {
      since: toUnixSeconds(toUtcDate(since)),
      until: toUnixSeconds(addDays(toUtcDate(until), 1)),
      limit,
    });

    const definitions = this.registry.forLevel('post');
    const metrics = this.metricNames(definitions, page.id);
    const concurrency = this.configService.get<number>(
      'insights.concurrency',
      3,
    );

    await mapWithConcurrency(posts, concurrency, async (post) => {
      const entries = metrics.length
        ? await this.fetchResilient(metrics, skipped, page.id, (batch) =>
            this.fbGraph.getObjectInsights(post.id, accessToken, batch),
          )
        : [];

      const { columns, extras } = this.resolveKpis(
        definitions,
        this.flattenObjectInsights(entries),
        POST_COLUMNS,
        page.id,
      );

      const reactions =
        toNumber(post.reactions?.summary?.total_count) ||
        this.sumBreakdown(columns.reactionsByType);
      const comments = toNumber(post.comments?.summary?.total_count);
      const shares = toNumber(post.shares?.count);
      const clicksByType = columns.clicksByType as
        Record<string, number> | undefined;
      const linkClicks = toNumber(
        clicksByType?.['link clicks'] ?? clicksByType?.link_clicks ?? 0,
      );
      const clicks = toNumber(columns.clicks);
      const reach = toNumber(columns.reach);
      const impressions = toNumber(columns.impressions);
      const engagements = reactions + comments + shares + clicks;
      const videoLengthSec = columns.videoLengthSec
        ? toNumber(columns.videoLengthSec)
        : null;
      const avgVideoWatchSec = toNumber(columns.avgVideoWatchSec);
      const { imageUrls, videoUrl } = extractPostMedia(post);

      const data = {
        ...columns,
        message: post.message ?? null,
        permalink: post.permalink_url ?? null,
        mediaType:
          post.attachments?.data?.[0]?.media_type ?? post.status_type ?? null,
        imageUrls: imageUrls.length
          ? (imageUrls as Prisma.InputJsonValue)
          : Prisma.DbNull,
        videoUrl,
        publishedAt: new Date(post.created_time),
        reactions,
        comments,
        shares,
        linkClicks,
        photoViews: toNumber(clicksByType?.['photo view'] ?? 0),
        otherClicks: toNumber(clicksByType?.['other clicks'] ?? 0),
        engagements,
        engagementRate: safeRatio(engagements, reach || impressions),
        ctr: safeRatio(linkClicks, impressions),
        isVideo: toNumber(columns.videoViews) > 0 || videoLengthSec !== null,
        videoLengthSec,
        videoRetentionRate: videoLengthSec
          ? safeRatio(avgVideoWatchSec, videoLengthSec)
          : null,
        extras: this.toJson(extras),
      };

      await this.prisma.pagePostInsight.upsert({
        where: { pageId_postId: { pageId: page.id, postId: post.id } },
        create: { pageId: page.id, postId: post.id, ...data },
        update: data,
      });
    });

    await this.rollUpPostsIntoDaily(page.id, since, until);

    return {
      scope: InsightSyncScope.POSTS,
      status: skipped.size
        ? InsightSyncStatus.PARTIAL
        : InsightSyncStatus.SUCCESS,
      recordsWritten: posts.length,
      skippedMetrics: [...skipped],
    };
  }

  /**
   * Link clicks, CTR, comments and shares only exist per post in the Graph
   * API, so the page-level daily row gets them by summing the day's posts.
   */
  private async rollUpPostsIntoDaily(
    pageId: string,
    since: Date,
    until: Date,
  ): Promise<void> {
    for (const day of eachDay(since, until)) {
      const nextDay = addDays(day, 1);
      const aggregate = await this.prisma.pagePostInsight.aggregate({
        where: { pageId, publishedAt: { gte: day, lt: nextDay } },
        _sum: {
          linkClicks: true,
          impressions: true,
          comments: true,
          shares: true,
          reactions: true,
        },
      });

      const linkClicks = aggregate._sum.linkClicks ?? 0;
      const postImpressions = aggregate._sum.impressions ?? 0;
      const existing = await this.prisma.pageInsightDaily.findUnique({
        where: { pageId_date: { pageId, date: day } },
      });

      if (!existing && linkClicks === 0 && postImpressions === 0) {
        continue;
      }

      const data = {
        linkClicks,
        comments: aggregate._sum.comments ?? 0,
        shares: aggregate._sum.shares ?? 0,
        // Page-level reaction metrics win when Facebook returned them; the
        // post sum is the fallback.
        reactions: existing?.reactions || (aggregate._sum.reactions ?? 0),
        ctr: safeRatio(linkClicks, existing?.impressions || postImpressions),
      };

      await this.prisma.pageInsightDaily.upsert({
        where: { pageId_date: { pageId, date: day } },
        create: { pageId, date: day, ...data },
        update: data,
      });
    }
  }

  // -----------------------------------------------------------------------
  // VIDEOS — views & retention
  // -----------------------------------------------------------------------

  private async syncVideos(
    page: FacebookPage,
    accessToken: string,
    since: Date,
    until: Date,
  ): Promise<SyncScopeResult> {
    const skipped = new Set<string>();
    const limit = this.configService.get<number>('insights.postsPerSync', 100);

    const videos = await this.fbGraph.getPageVideos(page.pageId, accessToken, {
      since: toUnixSeconds(toUtcDate(since)),
      until: toUnixSeconds(addDays(toUtcDate(until), 1)),
      limit,
    });

    const definitions = this.registry.forLevel('video');
    const metrics = this.metricNames(definitions, page.id);
    const concurrency = this.configService.get<number>(
      'insights.concurrency',
      3,
    );

    await mapWithConcurrency(videos, concurrency, async (video) => {
      const entries = metrics.length
        ? await this.fetchResilient(metrics, skipped, page.id, (batch) =>
            this.fbGraph.getObjectInsights(video.id, accessToken, batch),
          )
        : [];

      const { columns, extras } = this.resolveKpis(
        definitions,
        this.flattenObjectInsights(entries),
        VIDEO_COLUMNS,
        page.id,
      );

      const lengthSec = video.length ?? null;
      const avgWatchSec = toNumber(columns.avgWatchSec);
      const views = toNumber(columns.views);

      const data = {
        ...columns,
        postId: video.post_id ?? null,
        title: video.title ?? video.description?.slice(0, 500) ?? null,
        permalink: video.permalink_url ?? null,
        publishedAt: new Date(video.created_time),
        lengthSec,
        retentionRate: lengthSec ? safeRatio(avgWatchSec, lengthSec) : null,
        completionRate: safeRatio(toNumber(columns.viewsComplete), views),
        extras: this.toJson(extras),
      };

      await this.prisma.pageVideoInsight.upsert({
        where: { pageId_videoId: { pageId: page.id, videoId: video.id } },
        create: { pageId: page.id, videoId: video.id, ...data },
        update: data,
      });
    });

    return {
      scope: InsightSyncScope.VIDEOS,
      status: skipped.size
        ? InsightSyncStatus.PARTIAL
        : InsightSyncStatus.SUCCESS,
      recordsWritten: videos.length,
      skippedMetrics: [...skipped],
    };
  }

  // -----------------------------------------------------------------------
  // CONVERSATIONS — new inbox threads
  // -----------------------------------------------------------------------

  /**
   * Counts inbox threads per day from the `conversations` edge.
   *
   * The `page_messages_*` insight metrics are the least stable part of the
   * API, so the conversations edge is the source of truth here; the insight
   * metrics, when they do resolve, are still kept in `page_insight_metrics`.
   * Facebook exposes a thread's `updated_time` (last message), not its
   * creation time, so this is "threads active that day" — a thread that stays
   * quiet afterwards is counted on the day it arrived.
   */
  private async syncConversations(
    page: FacebookPage,
    accessToken: string,
    since: Date,
    until: Date,
  ): Promise<SyncScopeResult> {
    const limit = this.configService.get<number>('insights.postsPerSync', 100);

    const conversations = await this.fbGraph.getConversations(
      page.pageId,
      accessToken,
      {
        since: toUnixSeconds(toUtcDate(since)),
        until: toUnixSeconds(addDays(toUtcDate(until), 1)),
        limit: limit * 5,
      },
    );

    const perDay = new Map<string, { threads: number; messages: number }>();
    for (const conversation of conversations) {
      const key = formatDate(toUtcDate(conversation.updated_time));
      const bucket = perDay.get(key) ?? { threads: 0, messages: 0 };
      bucket.threads += 1;
      bucket.messages += toNumber(conversation.message_count);
      perDay.set(key, bucket);
    }

    let recordsWritten = 0;
    for (const day of eachDay(since, until)) {
      const bucket = perDay.get(formatDate(day));
      if (!bucket) {
        continue;
      }
      const data = {
        newConversations: bucket.threads,
        newMessages: bucket.messages,
      };
      await this.prisma.pageInsightDaily.upsert({
        where: { pageId_date: { pageId: page.id, date: day } },
        create: { pageId: page.id, date: day, ...data },
        update: data,
      });
      recordsWritten += 1;
    }

    return {
      scope: InsightSyncScope.CONVERSATIONS,
      status: InsightSyncStatus.SUCCESS,
      recordsWritten,
      skippedMetrics: [],
    };
  }

  // -----------------------------------------------------------------------
  // Shared plumbing
  // -----------------------------------------------------------------------

  /**
   * Requests `metrics` in batches and, when Facebook rejects a batch because
   * one of the names no longer exists, isolates the offender and retries the
   * rest.
   *
   * Facebook sometimes names the position (`metric[2] must be one of ...`),
   * which is the fast path; otherwise the batch is bisected, so the number of
   * extra calls stays logarithmic in the batch size instead of needing a
   * hardcoded list of retired metrics.
   */
  private async fetchResilient(
    metrics: string[],
    skipped: Set<string>,
    pageId: string,
    call: (batch: string[]) => Promise<FbInsightEntry[]>,
  ): Promise<FbInsightEntry[]> {
    const batchSize = this.configService.get<number>(
      'insights.metricBatchSize',
      20,
    );

    const entries: FbInsightEntry[] = [];
    for (let index = 0; index < metrics.length; index += batchSize) {
      entries.push(
        ...(await this.fetchBatch(
          metrics.slice(index, index + batchSize),
          skipped,
          pageId,
          call,
        )),
      );
    }
    return entries;
  }

  private async fetchBatch(
    metrics: string[],
    skipped: Set<string>,
    pageId: string,
    call: (batch: string[]) => Promise<FbInsightEntry[]>,
  ): Promise<FbInsightEntry[]> {
    if (metrics.length === 0) {
      return [];
    }

    try {
      return await call(metrics);
    } catch (error) {
      if (!(error instanceof FacebookInvalidMetricException)) {
        throw error;
      }

      if (metrics.length === 1) {
        this.registry.markUnsupported(metrics[0], pageId);
        skipped.add(metrics[0]);
        return [];
      }

      const { metricIndex } = error;
      if (metricIndex !== undefined && metricIndex < metrics.length) {
        const offender = metrics[metricIndex];
        this.registry.markUnsupported(offender, pageId);
        skipped.add(offender);
        return this.fetchBatch(
          metrics.filter((metric) => metric !== offender),
          skipped,
          pageId,
          call,
        );
      }

      const middle = Math.ceil(metrics.length / 2);
      const [head, tail] = [
        await this.fetchBatch(metrics.slice(0, middle), skipped, pageId, call),
        await this.fetchBatch(metrics.slice(middle), skipped, pageId, call),
      ];
      return [...head, ...tail];
    }
  }

  /** Every metric name the given definitions still want, de-duplicated. */
  private metricNames(definitions: KpiDefinition[], pageId: string): string[] {
    const names = new Set<string>();
    for (const definition of definitions) {
      for (const source of this.registry.usableSources(definition, pageId)) {
        names.add(source.metric);
      }
    }
    return [...names];
  }

  /**
   * Object-level insights are requested with no `period`, which used to mean
   * exactly one datapoint per metric. Facebook now answers some metrics
   * (confirmed on `post_total_media_view_unique`) with TWO entries sharing
   * the same name: a `lifetime` entry carrying the real total, and a `day`
   * entry breaking the last couple of days out — whose first bucket is
   * usually 0 for anything but a post published today. Keying a plain map
   * by `entry.name` let the `day` entry overwrite the correct `lifetime`
   * value, which is how `reach` ended up reading 0 for every post. The
   * `lifetime` entry wins when both are present.
   */
  private flattenObjectInsights(
    entries: FbInsightEntry[],
  ): Map<string, Datapoint> {
    const byName = new Map<string, FbInsightEntry[]>();
    for (const entry of entries) {
      const group = byName.get(entry.name);
      if (group) {
        group.push(entry);
      } else {
        byName.set(entry.name, [entry]);
      }
    }

    const datapoints = new Map<string, Datapoint>();
    for (const [name, group] of byName) {
      const chosen =
        group.find((entry) => entry.period === 'lifetime') ?? group[0];
      const first = chosen.values?.[0];
      if (first) {
        datapoints.set(name, this.toDatapoint(first.value));
      }
    }
    return datapoints;
  }

  private toDatapoint(value: unknown): Datapoint {
    if (value !== null && typeof value === 'object') {
      const breakdown = value as Record<string, number>;
      const total = Object.values(breakdown).reduce(
        (sum, entry) => sum + toNumber(entry),
        0,
      );
      return { value: total, breakdown };
    }
    return { value: toNumber(value) };
  }

  /**
   * Turns raw Graph datapoints into KPI values, following each definition's
   * fallback chain. Anything whose `column` is not a real column on the
   * target table lands in `extras` instead of being dropped.
   */
  private resolveKpis(
    definitions: KpiDefinition[],
    datapoints: Map<string, Datapoint>,
    schema: Map<string, ColumnKind>,
    pageId: string,
  ): { columns: Record<string, unknown>; extras: Record<string, unknown> } {
    const columns: Record<string, unknown> = {};
    const extras: Record<string, unknown> = {};

    for (const definition of definitions) {
      const resolved = this.resolveOne(definition, datapoints, pageId);
      if (resolved === undefined) {
        continue;
      }

      const kind = definition.column
        ? schema.get(definition.column)
        : undefined;
      if (definition.column && kind) {
        columns[definition.column] = coerceForColumn(kind, resolved);
      } else {
        extras[definition.key] = resolved;
      }
    }

    // Metrics Facebook returned that no KPI claims are still worth keeping —
    // they cost nothing and save a re-sync when a KPI is added later.
    for (const [metric, datapoint] of datapoints) {
      const claimed = definitions.some((definition) =>
        definition.sources.some((source) => source.metric === metric),
      );
      if (!claimed) {
        extras[metric] = datapoint.breakdown ?? datapoint.value;
      }
    }

    return { columns, extras };
  }

  private resolveOne(
    definition: KpiDefinition,
    datapoints: Map<string, Datapoint>,
    pageId: string,
  ): unknown {
    const sources = this.registry.usableSources(definition, pageId);

    if (definition.strategy === 'sum') {
      const present = sources
        .map((source) => datapoints.get(source.metric))
        .filter((datapoint): datapoint is Datapoint => datapoint !== undefined);
      if (present.length === 0) {
        return undefined;
      }
      if (definition.breakdown) {
        return Object.assign({}, ...present.map((d) => d.breakdown ?? {}));
      }
      return this.applyDivisor(
        definition,
        present.reduce((sum, datapoint) => sum + datapoint.value, 0),
      );
    }

    for (const source of sources) {
      const datapoint = datapoints.get(source.metric);
      if (datapoint === undefined) {
        continue;
      }
      if (definition.breakdown) {
        return datapoint.breakdown ?? { value: datapoint.value };
      }
      return this.applyDivisor(definition, datapoint.value);
    }

    return undefined;
  }

  private applyDivisor(definition: KpiDefinition, value: number): number {
    return definition.divisor ? value / definition.divisor : value;
  }

  /**
   * Narrows a plain object to what Prisma accepts for a nullable Json column,
   * collapsing "nothing to store" to SQL NULL rather than an empty object.
   */
  private toJson(
    value: Record<string, unknown> | undefined,
  ): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue {
    return value && Object.keys(value).length > 0
      ? (value as Prisma.InputJsonObject)
      : Prisma.DbNull;
  }

  private sumBreakdown(value: unknown): number {
    if (value === null || typeof value !== 'object') {
      return 0;
    }
    return Object.values(value as Record<string, unknown>).reduce<number>(
      (sum, entry) => sum + toNumber(entry),
      0,
    );
  }

  /**
   * Writes the raw datapoints. An upsert loop rather than createMany, because
   * Facebook restates recent days and every pass re-reads them, so writes have
   * to be idempotent.
   *
   * Prisma's upsert on a *compound* unique key is a findUnique followed by a
   * create, which is not atomic: two writers (two app instances, or an
   * overlapping manual sync) can both see "absent" and both insert. The P2002
   * recovery turns that race into the update it was always meant to be.
   */
  private async persistRawMetrics(
    rows: Prisma.PageInsightMetricCreateManyInput[],
  ): Promise<void> {
    for (const row of rows) {
      const where = {
        pageId_metric_period_endTime: {
          pageId: row.pageId,
          metric: row.metric,
          period: row.period ?? 'day',
          endTime: row.endTime as Date,
        },
      };
      const update = { value: row.value, breakdown: row.breakdown };

      try {
        await this.prisma.pageInsightMetric.upsert({
          where,
          create: row,
          update,
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          await this.prisma.pageInsightMetric.update({ where, data: update });
          continue;
        }
        throw error;
      }
    }
  }

  private async writeSyncLog(
    pageId: string,
    since: Date,
    until: Date,
    startedAt: Date,
    result: SyncScopeResult,
  ): Promise<void> {
    await this.prisma.insightSyncLog
      .create({
        data: {
          pageId,
          scope: result.scope,
          status: result.status,
          since,
          until,
          recordsWritten: result.recordsWritten,
          skippedMetrics: result.skippedMetrics.length
            ? result.skippedMetrics
            : Prisma.DbNull,
          message: result.message ?? null,
          startedAt,
          durationMs: Date.now() - startedAt.getTime(),
        },
      })
      .catch((error: Error) =>
        // A failed audit write must not fail the sync it is auditing.
        this.logger.warn(`Could not write insight sync log: ${error.message}`),
      );
  }
}
