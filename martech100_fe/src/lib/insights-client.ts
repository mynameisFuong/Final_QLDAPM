"use client";

/**
 * Browser-side fetchers for the real `/insights` backend, replacing
 * `mock-insights.ts`. Each function calls this app's own `/api/insights/*`
 * proxy routes (see src/app/api/insights) and maps the backend's raw
 * Prisma-shaped rows onto the `src/types/insights.ts` contract the
 * dashboards already render.
 */

import { apiFetch } from "./api-client";
import type {
  EngagementSentimentPoint,
  FollowerGrowthPoint,
  MetricDelta,
  NegativeFeedbackMetric,
  NegativeFeedbackTrendPoint,
  PageMetric,
  PlatformOverview,
  ReachSourcePoint,
  PageOption,
  PostMediaType,
  PostMetric,
  ReactionBreakdown,
  TimeSeriesPoint,
  VideoRetentionData,
} from "@/types/insights";

// ------------------------------------------------------------------- range

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Trailing `days` ending today (UTC) — mirrors the backend's own default. */
export function rangeForDays(days: number): { from: string; to: string } {
  const to = new Date();
  to.setUTCHours(0, 0, 0, 0);
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: isoDate(from), to: isoDate(to) };
}

// -------------------------------------------------------- backend payloads

type BackendPage = {
  id: string;
  pageId: string;
  pageName: string;
  category: string | null;
  avatarUrl: string | null;
  isActive: boolean;
};

type BackendChange = {
  current: number;
  previous: number;
  diff: number;
  changeRate: number;
};

type BackendOverview = {
  totals: Record<string, number>;
  previousTotals: Record<string, number>;
  change: Record<string, BackendChange>;
};

type BackendDailyRow = {
  date: string;
  reach: number;
  reachOrganic: number;
  reachPaid: number;
  reachViral: number;
  impressions: number;
  impressionsOrganic: number;
  impressionsPaid: number;
  impressionsViral: number;
  followsUnique: number;
  unfollows: number;
  engagementRate: number;
  reactions: number;
  comments: number;
  shares: number;
  negativeFeedback: number;
  [key: string]: unknown;
};

type BackendDaily = { series: BackendDailyRow[] };

type ByType = Record<string, number> | null | undefined;

type BackendNegativeFeedback = {
  totals: {
    negativeFeedback: number;
    negativeFeedbackUnique: number;
    byType: ByType;
  };
  series: Array<{ date: string; negativeFeedbackByType: ByType }>;
};

type BackendPostRow = {
  postId: string;
  message: string | null;
  permalink: string | null;
  mediaType: string | null;
  publishedAt: string;
  reach: number;
  impressions: number;
  reactions: number;
  comments: number;
  shares: number;
  linkClicks: number;
  engagements: number;
  engagementRate: number;
  ctr: number;
  reactionsByType: ByType;
  negativeFeedbackByType: ByType;
  isVideo: boolean;
  videoViews3s: number;
  videoViewsComplete: number;
  avgVideoWatchSec: number;
  videoLengthSec: number | null;
  imageUrls: unknown;
  videoUrl: string | null;
};

type BackendTopPosts = { posts: BackendPostRow[] };

type BackendVideoRow = {
  postId: string | null;
  retentionCurve: unknown;
};

type BackendVideos = { videos: BackendVideoRow[] };

// ------------------------------------------------------------------ pages

export async function fetchInsightPages(): Promise<PageOption[]> {
  const pages = await apiFetch<BackendPage[]>("insights/pages");
  return pages
    .filter((page) => page.isActive)
    .map((page) => ({
      pageId: page.pageId,
      pageName: page.pageName,
      avatarUrl: page.avatarUrl,
    }));
}

/** Platform-wide roll-up across every linked Page, for the homepage. */
export async function fetchPlatformOverview(
  range: { from: string; to: string },
  signal?: AbortSignal,
): Promise<PlatformOverview> {
  return apiFetch<PlatformOverview>(
    `insights/overview?from=${range.from}&to=${range.to}`,
    { signal },
  );
}

/**
 * Re-syncs one Page from Facebook. `refreshToken` also re-reads and stores
 * that Page's access token first, which is what makes this usable as a
 * recovery action: a Page whose token went stale reads zero on every metric
 * until the token is replaced.
 */
export async function syncPageInsights(
  pageId: string,
  options: { from?: string; to?: string; refreshToken?: boolean } = {},
): Promise<{ recordsWritten?: number; tokenRefreshed?: boolean }> {
  return apiFetch(`insights/pages/${pageId}/sync`, {
    method: "POST",
    body: JSON.stringify(options),
  });
}

// ---------------------------------------------------------------- helpers

function sumByType(byType: ByType, keys: string[]): number {
  if (!byType) return 0;
  for (const key of keys) {
    if (key in byType) return Number(byType[key]) || 0;
  }
  return 0;
}

const HIDE_POST_KEYS = ["hide_clicks", "HIDE_CLICKS"];
const HIDE_ALL_KEYS = ["hide_all_clicks", "HIDE_ALL_CLICKS"];
const REPORT_SPAM_KEYS = ["report_spam_clicks", "REPORT_SPAM_CLICKS"];
const UNLIKE_KEYS = ["unlike_page_clicks", "UNLIKE_PAGE_CLICKS"];

function toDelta(
  totals: Record<string, number>,
  previousTotals: Record<string, number>,
  change: Record<string, BackendChange>,
  key: string,
  scale = 1,
): MetricDelta {
  const entry = change[key];
  if (entry) {
    return {
      current: entry.current * scale,
      previous: entry.previous * scale,
      changePercent: entry.previous === 0 ? null : entry.changeRate * 100,
    };
  }
  const current = Number(totals[key] ?? 0) * scale;
  const previous = Number(previousTotals[key] ?? 0) * scale;
  return {
    current,
    previous,
    changePercent: previous === 0 ? null : ((current - previous) / previous) * 100,
  };
}

function mapMediaType(raw: string | null, isVideo: boolean): PostMediaType {
  const value = (raw ?? "").toLowerCase();
  if (isVideo || value.includes("video")) return "video";
  if (value.includes("photo") || value.includes("image")) return "photo";
  if (value.includes("link") || value.includes("share")) return "link";
  return "status";
}

function mapReactions(byType: ByType, total: number): ReactionBreakdown {
  const get = (keys: string[]) => sumByType(byType, keys);
  const like = get(["like", "LIKE"]);
  const love = get(["love", "LOVE"]);
  const haha = get(["haha", "HAHA"]);
  const wow = get(["wow", "WOW"]);
  const sad = get(["sad", "SAD"]);
  const angry = get(["anger", "angry", "ANGER"]);
  const known = like + love + haha + wow + sad + angry;
  // No per-type breakdown from the Graph API for this post — show the total
  // as "like" rather than rendering a chart that lies with every bar at 0.
  if (known === 0 && total > 0) {
    return { like: total, love: 0, haha: 0, wow: 0, sad: 0, angry: 0 };
  }
  return { like, love, haha, wow, sad, angry };
}

function mapRetentionCurve(raw: unknown): VideoRetentionData[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return (raw as Array<Record<string, unknown>>)
      .map((point) => ({
        second: Number(point.second ?? point.offset ?? 0),
        retentionPercent: Number(point.retentionPercent ?? point.value ?? 0),
      }))
      .filter((point) => Number.isFinite(point.second))
      .sort((a, b) => a.second - b.second);
  }
  if (typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .map(([second, value]) => {
        const numeric = Number(value);
        return {
          second: Number(second),
          retentionPercent: numeric <= 1 ? numeric * 100 : numeric,
        };
      })
      .filter((point) => Number.isFinite(point.second))
      .sort((a, b) => a.second - b.second);
  }
  return [];
}

/** The post's own photo, if it has one — first entry of the stored `image_urls` array. */
function firstImageUrl(imageUrls: unknown): string | null {
  if (!Array.isArray(imageUrls)) return null;
  const first = imageUrls.find((url): url is string => typeof url === "string");
  return first ?? null;
}

function mapPostRow(
  row: BackendPostRow,
  pageId: string,
  pageName: string,
): PostMetric {
  const reach = Number(row.reach ?? 0);
  const reactionsTotal = Number(row.reactions ?? 0);
  const comments = Number(row.comments ?? 0);
  const shares = Number(row.shares ?? 0);
  const engagement = Number(row.engagements ?? reactionsTotal + comments + shares);

  return {
    postId: row.postId,
    pageId,
    pageName,
    message: row.message ?? "",
    thumbnailUrl: firstImageUrl(row.imageUrls),
    permalink: row.permalink ?? "",
    mediaType: mapMediaType(row.mediaType, row.isVideo),
    createdTime: row.publishedAt,

    reach,
    impressions: Number(row.impressions ?? 0),
    reactions: mapReactions(row.reactionsByType, reactionsTotal),
    reactionsTotal,
    comments,
    shares,
    engagement,
    engagementRate: Number((Number(row.engagementRate ?? 0) * 100).toFixed(2)),
    linkClicks: Number(row.linkClicks ?? 0),
    ctr: Number((Number(row.ctr ?? 0) * 100).toFixed(2)),

    video: row.isVideo
      ? {
          views3s: Number(row.videoViews3s ?? 0),
          views1min: Number(row.videoViewsComplete ?? 0),
          avgWatchTimeSeconds: Number(row.avgVideoWatchSec ?? 0),
          durationSeconds: Number(row.videoLengthSec ?? 0),
          retentionCurve: [],
        }
      : null,

    negativeFeedback: {
      hidePost: sumByType(row.negativeFeedbackByType, HIDE_POST_KEYS),
      hideAllPosts: sumByType(row.negativeFeedbackByType, HIDE_ALL_KEYS),
      reportSpam: sumByType(row.negativeFeedbackByType, REPORT_SPAM_KEYS),
      unlikePage: 0,
      reach,
    },

    // Per-post ad spend isn't tracked by the backend yet — only page-level ads.
    ads: null,
  };
}

// --------------------------------------------------------- page dashboard

export async function fetchPageMetric(
  pageId: string,
  pageName: string,
  range: { from: string; to: string },
): Promise<PageMetric> {
  const { from, to } = range;
  const qs = `?from=${from}&to=${to}`;

  const [overview, daily, negativeFeedback] = await Promise.all([
    apiFetch<BackendOverview>(`insights/pages/${pageId}/overview${qs}`),
    apiFetch<BackendDaily>(`insights/pages/${pageId}/daily${qs}`),
    apiFetch<BackendNegativeFeedback>(
      `insights/pages/${pageId}/negative-feedback${qs}`,
    ),
  ]);

  const { totals, previousTotals, change } = overview;

  const engagementRateTrend: TimeSeriesPoint[] = daily.series.map((row) => ({
    date: row.date,
    value: Number((Number(row.engagementRate) * 100).toFixed(2)),
  }));
  const followerGrowthTrend: FollowerGrowthPoint[] = daily.series.map((row) => {
    const newFollowers = Number(row.followsUnique ?? 0);
    const unfollows = Number(row.unfollows ?? 0);
    return { date: row.date, newFollowers, unfollows, net: newFollowers - unfollows };
  });
  const negativeFeedbackTrend: NegativeFeedbackTrendPoint[] =
    negativeFeedback.series.map((row) => ({
      date: row.date,
      hidePost: sumByType(row.negativeFeedbackByType, HIDE_POST_KEYS),
      hideAllPosts: sumByType(row.negativeFeedbackByType, HIDE_ALL_KEYS),
      reportSpam: sumByType(row.negativeFeedbackByType, REPORT_SPAM_KEYS),
    }));

  const reachSourceTrend: ReachSourcePoint[] = daily.series.map((row) => ({
    date: row.date,
    all: Number(row.reach ?? 0),
    organic: Number(row.reachOrganic ?? 0),
    paid: Number(row.reachPaid ?? 0),
    viral: Number(row.reachViral ?? 0),
  }));
  const impressionsSourceTrend: ReachSourcePoint[] = daily.series.map((row) => ({
    date: row.date,
    all: Number(row.impressions ?? 0),
    organic: Number(row.impressionsOrganic ?? 0),
    paid: Number(row.impressionsPaid ?? 0),
    viral: Number(row.impressionsViral ?? 0),
  }));

  // Negative feedback is reported by type, so the daily total comes from the
  // breakdown rather than the daily table's own counter.
  const negativeByDate = new Map(
    negativeFeedbackTrend.map((row) => [
      row.date,
      row.hidePost + row.hideAllPosts + row.reportSpam,
    ]),
  );
  const engagementSentimentTrend: EngagementSentimentPoint[] = daily.series.map(
    (row) => {
      const reactions = Number(row.reactions ?? 0);
      const comments = Number(row.comments ?? 0);
      const shares = Number(row.shares ?? 0);
      return {
        date: row.date,
        reactions,
        comments,
        shares,
        positive: reactions + comments + shares,
        negative:
          negativeByDate.get(row.date) ?? Number(row.negativeFeedback ?? 0),
      };
    },
  );

  const hasAds = Number(totals.adSpend ?? 0) > 0;
  const negativeFeedbackMetric: NegativeFeedbackMetric = {
    hidePost: sumByType(negativeFeedback.totals.byType, HIDE_POST_KEYS),
    hideAllPosts: sumByType(negativeFeedback.totals.byType, HIDE_ALL_KEYS),
    reportSpam: sumByType(negativeFeedback.totals.byType, REPORT_SPAM_KEYS),
    unlikePage: sumByType(negativeFeedback.totals.byType, UNLIKE_KEYS),
    reach: Number(totals.reach ?? 0),
  };

  return {
    pageId,
    pageName,
    avatarUrl: null,
    category: "",

    reach: toDelta(totals, previousTotals, change, "reach"),
    impressions: toDelta(totals, previousTotals, change, "impressions"),
    netFollowerGrowth: toDelta(totals, previousTotals, change, "netFollowerGrowth"),
    followersTotal: Number(totals.totalFollowers ?? 0),
    engagement: toDelta(totals, previousTotals, change, "engagements"),
    engagementRate: toDelta(totals, previousTotals, change, "engagementRate", 100),
    shares: toDelta(totals, previousTotals, change, "shares"),
    newConversations: toDelta(totals, previousTotals, change, "newConversations"),
    negativeEngagement: toDelta(
      totals,
      previousTotals,
      change,
      "negativeFeedback",
    ),

    ads: hasAds
      ? {
          spend: Number(totals.adSpend ?? 0),
          cpc: Number(totals.cpc ?? 0),
          costPerMessage: Number(totals.costPerMessage ?? 0),
          linkClicks: Number(totals.adLinkClicks ?? 0),
          messagingConversations: Number(totals.messagingConversationsStarted ?? 0),
          currency: "VND",
        }
      : null,

    followerGrowthTrend,
    engagementRateTrend,
    negativeFeedbackTrend,
    negativeFeedback: negativeFeedbackMetric,

    reachBySource: {
      all: toDelta(totals, previousTotals, change, "reach"),
      organic: toDelta(totals, previousTotals, change, "reachOrganic"),
      paid: toDelta(totals, previousTotals, change, "reachPaid"),
      viral: toDelta(totals, previousTotals, change, "reachViral"),
    },
    reachSourceTrend,
    impressionsSourceTrend,
    engagementSentimentTrend,
  };
}

/** Sums per-date series from several pages into one, missing days as 0. */
function mergeByDate<T extends { date: string }>(
  series: T[][],
  build: (date: string, rows: T[]) => T,
): T[] {
  const dates = Array.from(new Set(series.flat().map((row) => row.date))).sort();
  return dates.map((date) =>
    build(
      date,
      series.map((rows) => rows.find((row) => row.date === date)).filter(Boolean) as T[],
    ),
  );
}

/** "Tất cả các Page" — sums every page's metric into one. */
export function aggregatePageMetrics(metrics: PageMetric[]): PageMetric {
  if (metrics.length === 0) {
    throw new Error("Không có Page nào để tổng hợp.");
  }

  const sumDelta = (pick: (m: PageMetric) => MetricDelta): MetricDelta => {
    const current = metrics.reduce((total, m) => total + pick(m).current, 0);
    const previous = metrics.reduce((total, m) => total + pick(m).previous, 0);
    return {
      current,
      previous,
      changePercent: previous === 0 ? null : ((current - previous) / previous) * 100,
    };
  };

  const sumSourceSeries = (
    pick: (m: PageMetric) => ReachSourcePoint[],
  ): ReachSourcePoint[] =>
    mergeByDate(metrics.map(pick), (date, rows) => ({
      date,
      all: rows.reduce((total, row) => total + row.all, 0),
      organic: rows.reduce((total, row) => total + row.organic, 0),
      paid: rows.reduce((total, row) => total + row.paid, 0),
      viral: rows.reduce((total, row) => total + row.viral, 0),
    }));

  const reach = sumDelta((m) => m.reach);
  const engagement = sumDelta((m) => m.engagement);
  const hasAds = metrics.some((m) => m.ads);

  return {
    pageId: "all",
    pageName: "Tất cả các Page",
    avatarUrl: null,
    category: "",

    reach,
    impressions: sumDelta((m) => m.impressions),
    netFollowerGrowth: sumDelta((m) => m.netFollowerGrowth),
    followersTotal: metrics.reduce((total, m) => total + m.followersTotal, 0),
    engagement,
    engagementRate: {
      current: reach.current === 0 ? 0 : Number(((engagement.current / reach.current) * 100).toFixed(2)),
      previous: reach.previous === 0 ? 0 : Number(((engagement.previous / reach.previous) * 100).toFixed(2)),
      changePercent: null,
    },
    shares: sumDelta((m) => m.shares),
    newConversations: sumDelta((m) => m.newConversations),
    negativeEngagement: sumDelta((m) => m.negativeEngagement),

    ads: hasAds
      ? {
          spend: metrics.reduce((t, m) => t + (m.ads?.spend ?? 0), 0),
          cpc: safeAverage(
            metrics.reduce((t, m) => t + (m.ads?.spend ?? 0), 0),
            metrics.reduce((t, m) => t + (m.ads?.linkClicks ?? 0), 0),
          ),
          costPerMessage: safeAverage(
            metrics.reduce((t, m) => t + (m.ads?.spend ?? 0), 0),
            metrics.reduce((t, m) => t + (m.ads?.messagingConversations ?? 0), 0),
          ),
          linkClicks: metrics.reduce((t, m) => t + (m.ads?.linkClicks ?? 0), 0),
          messagingConversations: metrics.reduce(
            (t, m) => t + (m.ads?.messagingConversations ?? 0),
            0,
          ),
          currency: "VND",
        }
      : null,

    engagementRateTrend: mergeByDate(
      metrics.map((m) => m.engagementRateTrend),
      (date, rows) => ({
        date,
        value: Number((rows.reduce((t, r) => t + r.value, 0) / rows.length).toFixed(2)),
      }),
    ),
    followerGrowthTrend: mergeByDate(
      metrics.map((m) => m.followerGrowthTrend),
      (date, rows) => {
        const newFollowers = rows.reduce((t, r) => t + r.newFollowers, 0);
        const unfollows = rows.reduce((t, r) => t + r.unfollows, 0);
        return { date, newFollowers, unfollows, net: newFollowers - unfollows };
      },
    ),
    negativeFeedbackTrend: mergeByDate(
      metrics.map((m) => m.negativeFeedbackTrend),
      (date, rows) => ({
        date,
        hidePost: rows.reduce((t, r) => t + r.hidePost, 0),
        hideAllPosts: rows.reduce((t, r) => t + r.hideAllPosts, 0),
        reportSpam: rows.reduce((t, r) => t + r.reportSpam, 0),
      }),
    ),
    negativeFeedback: {
      hidePost: metrics.reduce((t, m) => t + m.negativeFeedback.hidePost, 0),
      hideAllPosts: metrics.reduce((t, m) => t + m.negativeFeedback.hideAllPosts, 0),
      reportSpam: metrics.reduce((t, m) => t + m.negativeFeedback.reportSpam, 0),
      unlikePage: metrics.reduce((t, m) => t + m.negativeFeedback.unlikePage, 0),
      reach: reach.current,
    },

    reachBySource: {
      all: reach,
      organic: sumDelta((m) => m.reachBySource.organic),
      paid: sumDelta((m) => m.reachBySource.paid),
      viral: sumDelta((m) => m.reachBySource.viral),
    },
    reachSourceTrend: sumSourceSeries((m) => m.reachSourceTrend),
    impressionsSourceTrend: sumSourceSeries((m) => m.impressionsSourceTrend),
    engagementSentimentTrend: mergeByDate(
      metrics.map((m) => m.engagementSentimentTrend),
      (date, rows) => ({
        date,
        reactions: rows.reduce((t, r) => t + r.reactions, 0),
        comments: rows.reduce((t, r) => t + r.comments, 0),
        shares: rows.reduce((t, r) => t + r.shares, 0),
        positive: rows.reduce((t, r) => t + r.positive, 0),
        negative: rows.reduce((t, r) => t + r.negative, 0),
      }),
    ),
  };
}

function safeAverage(total: number, count: number): number {
  return count > 0 ? Math.round(total / count) : 0;
}

export interface DailyMetricRow {
  date: string;
  reach: number;
  impressions: number;
  newFollowers: number;
  unfollows: number;
  netFollowerGrowth: number;
  engagementRatePercent: number;
  reactions: number;
  comments: number;
  shares: number;
  negativeFeedback: number;
}

/** One merged day-by-day table out of a PageMetric's several per-metric trend arrays, for the Excel export. */
export function buildDailyRows(metric: PageMetric): DailyMetricRow[] {
  const byDate = new Map<string, DailyMetricRow>();
  const row = (date: string): DailyMetricRow => {
    let existing = byDate.get(date);
    if (!existing) {
      existing = {
        date,
        reach: 0,
        impressions: 0,
        newFollowers: 0,
        unfollows: 0,
        netFollowerGrowth: 0,
        engagementRatePercent: 0,
        reactions: 0,
        comments: 0,
        shares: 0,
        negativeFeedback: 0,
      };
      byDate.set(date, existing);
    }
    return existing;
  };

  for (const point of metric.reachSourceTrend) row(point.date).reach = point.all;
  for (const point of metric.impressionsSourceTrend) row(point.date).impressions = point.all;
  for (const point of metric.followerGrowthTrend) {
    const target = row(point.date);
    target.newFollowers = point.newFollowers;
    target.unfollows = point.unfollows;
    target.netFollowerGrowth = point.net;
  }
  for (const point of metric.engagementRateTrend) row(point.date).engagementRatePercent = point.value;
  for (const point of metric.engagementSentimentTrend) {
    const target = row(point.date);
    target.reactions = point.reactions;
    target.comments = point.comments;
    target.shares = point.shares;
    target.negativeFeedback = point.negative;
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

// -------------------------------------------------------------------- posts

export async function fetchTopPosts(
  pageId: string,
  pageName: string,
  range: { from: string; to: string },
  limit = 50,
): Promise<PostMetric[]> {
  const { from, to } = range;
  const { posts } = await apiFetch<BackendTopPosts>(
    `insights/pages/${pageId}/top-posts?from=${from}&to=${to}&limit=${limit}&sortBy=publishedAt&order=desc`,
  );
  return posts.map((row) => mapPostRow(row, pageId, pageName));
}

/** `pageIds` empty means every Page; otherwise just that subset. */
export async function fetchPostsForScope(
  pageIds: string[],
  pages: PageOption[],
  range: { from: string; to: string },
): Promise<PostMetric[]> {
  const targets = pageIds.length === 0 ? pages : pages.filter((p) => pageIds.includes(p.pageId));
  const perPage = await Promise.all(
    targets.map((page) => fetchTopPosts(page.pageId, page.pageName, range)),
  );
  return perPage
    .flat()
    .sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime());
}

/** Best-effort lookup for the post detail page: no single-post endpoint exists yet. */
export async function fetchPostById(
  postId: string,
  pages: PageOption[],
  days = 90,
): Promise<PostMetric | undefined> {
  // A post id is "{pageId}_{postId}", so the owning Page is known exactly.
  // Searching a different Page would either miss the post or return one that
  // merely shares an id suffix.
  const pageId = postId.split("_")[0];
  const page = pages.find((p) => p.pageId === pageId);
  if (!page) return undefined;

  const range = rangeForDays(days);
  const posts = await fetchTopPosts(page.pageId, page.pageName, range, 100);
  const post = posts.find((candidate) => candidate.postId === postId);
  if (!post || !post.video) return post;

  try {
    const { from, to } = range;
    const { videos } = await apiFetch<BackendVideos>(
      `insights/pages/${page.pageId}/videos?from=${from}&to=${to}&limit=100`,
    );
    const video = videos.find((row) => row.postId === postId);
    if (video) {
      post.video.retentionCurve = mapRetentionCurve(video.retentionCurve);
    }
  } catch {
    // Retention curve is a nice-to-have; the rest of the post still renders.
  }

  return post;
}
