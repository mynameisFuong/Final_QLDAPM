"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  LuActivity,
  LuArrowRight,
  LuDownload,
  LuExternalLink,
  LuEye,
  LuFlame,
  LuLayers,
  LuMessageSquare,
  LuRefreshCw,
} from "react-icons/lu";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { AlertIcon } from "@/app/workspace/components/icons";
import { FacebookPageAvatar } from "@/app/workspace/facebook/facebook-page-avatar";
import {
  inboxUi,
  type UnifiedAccount,
} from "@/app/workspace/inbox-shared";
import { loadYouTubeChannelDirectory } from "@/app/workspace/youtube/channel-directory";
import type { AnalyticsResponse } from "@/app/workspace/youtube/analytics-dashboard";
import type { YouTubeChannel } from "@/app/workspace/youtube/youtube-types";
import { apiFetch } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import {
  choiceFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import {
  getAvailablePages,
  type AvailablePage,
} from "@/services/pageAccessService";
import { listUnifiedConversations } from "@/services/unifiedInboxService";

type PeriodDays = "7" | "28" | "90" | "all";
type PlatformFilter = "all" | "facebook" | "zalo" | "tiktok" | "youtube";
type CompareMetric = "reachViews" | "engagements";
type TopSort = "reachViews" | "engagements";

type FbOverviewResponse = {
  range: { from: string; to: string };
  totals: {
    posts: number;
    comments: number;
    reactions: number;
    shares: number;
    newConversations: number;
    reach: number;
    engagements: number;
  };
  daily: Array<{
    date: string;
    posts: number;
    comments: number;
    reactions?: number;
    shares: number;
    newConversations: number;
    reach?: number;
    engagements?: number;
  }>;
  topPages: Array<{
    pageId: string;
    pageName: string;
    avatarUrl: string | null;
    posts: number;
    comments: number;
    shares: number;
    newConversations: number;
  }>;
};

type FbPostsSummary = {
  totalPosts: number;
  reach?: number;
  impressions?: number;
  reactions: number;
  comments: number;
  shares: number;
  engagements: number;
};

type FbPostRow = {
  id: string;
  postId: string;
  pageId: string;
  message: string | null;
  permalink: string | null;
  publishedAt: string | null;
  reach?: number | null;
  impressions?: number | null;
  views?: number | null;
  engagements?: number | null;
  reactions?: number | null;
  comments?: number | null;
  shares?: number | null;
  page?: { pageId: string; pageName: string; avatarUrl: string | null } | null;
};

type TikTokVideoRow = {
  id: string;
  title?: string;
  video_description?: string;
  share_url?: string;
  create_time?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  view_count?: number;
  account: {
    openId: string;
    displayName: string;
    username?: string;
    connectionType: "OAUTH" | "PUBLIC_CRAWL";
  };
};

type YouTubeVideoRow = {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  contentType: string;
  thumbnail: string | null;
  publishedAt: string | null;
  views: string | null;
  likes: string | null;
  comments: string | null;
};

type ChannelInboxStats = {
  totalAll: number;
  unreadTotal: number;
  unansweredTotal: number;
  accounts: UnifiedAccount[];
};

type TopContentItem = {
  key: string;
  platform: "facebook" | "tiktok" | "youtube";
  channelName: string;
  title: string;
  url: string | null;
  publishedAt: string | null;
  reachViews: number;
  engagements: number;
};

const PERIOD_CODEC = choiceFilterCodec<PeriodDays>(["7", "28", "90", "all"]);
const PLATFORM_CODEC = choiceFilterCodec<PlatformFilter>([
  "all",
  "facebook",
  "zalo",
  "tiktok",
  "youtube",
]);

const numFmt = new Intl.NumberFormat("vi-VN");

function compactNum(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return numFmt.format(Math.round(value));
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildDateRange(days: number): { from: string; to: string; dates: string[] } {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(toIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return { from: toIsoDate(start), to: toIsoDate(end), dates };
}

function parseNum(value: string | number | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function formatShortDate(iso: string): string {
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

const PLATFORM_LABELS: Record<Exclude<PlatformFilter, "all">, string> = {
  facebook: "Facebook",
  zalo: "Zalo",
  tiktok: "TikTok",
  youtube: "YouTube",
};

const PLATFORM_COLORS: Record<"facebook" | "tiktok" | "youtube" | "zalo", string> = {
  facebook: "#2563EB",
  tiktok: "#14B8A6",
  youtube: "#EF4444",
  zalo: "#0068FF",
};

export function OmnichannelReportsDashboard() {
  const [period, setPeriod] = useUrlFilterState<PeriodDays>(
    "period",
    "28",
    PERIOD_CODEC,
  );
  const [platform, setPlatform] = useUrlFilterState<PlatformFilter>(
    "platform",
    "all",
    PLATFORM_CODEC,
  );
  const [compareMetric, setCompareMetric] =
    useState<CompareMetric>("reachViews");
  const [topSort, setTopSort] = useState<TopSort>("reachViews");
  const [searchQuery, setSearchQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const [fbSummary, setFbSummary] = useState<FbOverviewResponse | null>(null);
  const [fbPostsSummary, setFbPostsSummary] = useState<FbPostsSummary | null>(null);
  const [fbPages, setFbPages] = useState<AvailablePage[]>([]);
  const [fbPosts, setFbPosts] = useState<FbPostRow[]>([]);

  const [tiktokAccounts, setTiktokAccounts] = useState<
    AccountsResponse["accounts"]
  >([]);
  const [tiktokVideos, setTiktokVideos] = useState<TikTokVideoRow[]>([]);

  const [ytChannels, setYtChannels] = useState<YouTubeChannel[]>([]);
  const [ytAnalytics, setYtAnalytics] = useState<AnalyticsResponse | null>(null);
  const [ytVideos, setYtVideos] = useState<YouTubeVideoRow[]>([]);

  const [cskhAll, setCskhAll] = useState<ChannelInboxStats>({
    totalAll: 0,
    unreadTotal: 0,
    unansweredTotal: 0,
    accounts: [],
  });
  const [cskhFb, setCskhFb] = useState<ChannelInboxStats>({
    totalAll: 0,
    unreadTotal: 0,
    unansweredTotal: 0,
    accounts: [],
  });
  const [cskhZalo, setCskhZalo] = useState<ChannelInboxStats>({
    totalAll: 0,
    unreadTotal: 0,
    unansweredTotal: 0,
    accounts: [],
  });

  const range = useMemo(
    () => (period === "all" ? null : buildDateRange(Number(period))),
    [period],
  );

  const loadAll = useCallback(
    async (signal?: AbortSignal, isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      const todayIso = toIsoDate(new Date());
      const overviewFrom = range ? range.from : "2020-01-01";
      const overviewTo = range ? range.to : todayIso;

      const fbPostsParams = new URLSearchParams({
        page: "1",
        pageSize: "200",
        sortBy: "engagements",
        order: "desc",
      });
      if (range) {
        fbPostsParams.set("from", range.from);
        fbPostsParams.set("to", range.to);
      }

      const ytDays = period === "28" ? "30" : period;
      const ytAnalyticsQuery = new URLSearchParams({
        channelId: "all",
        days: ytDays,
      });
      const ytVideosQuery = new URLSearchParams({
        page: "1",
        sort: "views",
      });
      if (range) {
        ytVideosQuery.set("dateFrom", range.from);
        ytVideosQuery.set("dateTo", range.to);
      }

      const [
        fbSummaryRes,
        fbPagesRes,
        fbPostsRes,
        tiktokAccountsRes,
        tiktokVideosRes,
        ytChannelsRes,
        ytAnalyticsRes,
        ytVideosRes,
        inboxAllRes,
        inboxFbRes,
        inboxZaloRes,
      ] = await Promise.allSettled([
        apiFetch<FbOverviewResponse>(
          `insights/overview?from=${overviewFrom}&to=${overviewTo}`,
          { signal },
        ),
        getAvailablePages(),
        apiFetch<{ posts?: FbPostRow[]; summary?: FbPostsSummary }>(
          `insights/posts?${fbPostsParams.toString()}`,
          { signal },
        ),
        apiFetch<AccountsResponse>("tiktok/accounts", { signal }),
        apiFetch<{ videos?: TikTokVideoRow[] }>("tiktok/videos", { signal }),
        loadYouTubeChannelDirectory(signal),
        apiFetch<AnalyticsResponse>(`youtube/analytics?${ytAnalyticsQuery}`, {
          signal,
        }),
        apiFetch<{ videos?: YouTubeVideoRow[] }>(
          `youtube/videos?${ytVideosQuery}`,
          { signal },
        ),
        listUnifiedConversations({ limit: 1, offset: 0 }, signal),
        listUnifiedConversations(
          { source: "FACEBOOK", limit: 1, offset: 0 },
          signal,
        ),
        listUnifiedConversations(
          { source: "ZALO", limit: 1, offset: 0 },
          signal,
        ),
      ]);

      if (signal?.aborted) return;

      const failedChannels: string[] = [];

      if (fbSummaryRes.status === "fulfilled") {
        setFbSummary(fbSummaryRes.value);
      } else {
        setFbSummary(null);
        failedChannels.push("Facebook Insights");
      }

      if (fbPagesRes.status === "fulfilled") {
        setFbPages(fbPagesRes.value);
      } else {
        setFbPages([]);
      }

      if (fbPostsRes.status === "fulfilled") {
        setFbPosts(fbPostsRes.value.posts ?? []);
        setFbPostsSummary(fbPostsRes.value.summary ?? null);
      } else {
        setFbPosts([]);
        setFbPostsSummary(null);
      }

      if (tiktokAccountsRes.status === "fulfilled") {
        setTiktokAccounts(tiktokAccountsRes.value.accounts ?? []);
      } else {
        setTiktokAccounts([]);
        failedChannels.push("TikTok");
      }

      if (tiktokVideosRes.status === "fulfilled") {
        setTiktokVideos(tiktokVideosRes.value.videos ?? []);
      } else {
        setTiktokVideos([]);
      }

      if (ytChannelsRes.status === "fulfilled") {
        setYtChannels(ytChannelsRes.value);
      } else {
        setYtChannels([]);
        failedChannels.push("YouTube");
      }

      if (ytAnalyticsRes.status === "fulfilled") {
        setYtAnalytics(ytAnalyticsRes.value);
      } else {
        setYtAnalytics(null);
      }

      if (ytVideosRes.status === "fulfilled") {
        setYtVideos(ytVideosRes.value.videos ?? []);
      } else {
        setYtVideos([]);
      }

      if (inboxAllRes.status === "fulfilled") {
        setCskhAll({
          totalAll: inboxAllRes.value.totalAll ?? 0,
          unreadTotal: inboxAllRes.value.unreadTotal ?? 0,
          unansweredTotal: inboxAllRes.value.unansweredTotal ?? 0,
          accounts: inboxAllRes.value.accounts ?? [],
        });
      } else {
        failedChannels.push("Hộp thư CSKH");
      }

      if (inboxFbRes.status === "fulfilled") {
        setCskhFb({
          totalAll: inboxFbRes.value.totalAll ?? 0,
          unreadTotal: inboxFbRes.value.unreadTotal ?? 0,
          unansweredTotal: inboxFbRes.value.unansweredTotal ?? 0,
          accounts: inboxFbRes.value.accounts ?? [],
        });
      }

      if (inboxZaloRes.status === "fulfilled") {
        setCskhZalo({
          totalAll: inboxZaloRes.value.totalAll ?? 0,
          unreadTotal: inboxZaloRes.value.unreadTotal ?? 0,
          unansweredTotal: inboxZaloRes.value.unansweredTotal ?? 0,
          accounts: inboxZaloRes.value.accounts ?? [],
        });
      }

      setWarnings(failedChannels);
      setLastUpdated(
        new Intl.DateTimeFormat("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          day: "2-digit",
          month: "2-digit",
        }).format(new Date()),
      );
      setLoading(false);
      setRefreshing(false);
    },
    [period, range],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load omnichannel report metrics on period change
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const rangeStartMs = useMemo(
    () => (range ? Date.parse(`${range.from}T00:00:00`) : 0),
    [range],
  );
  const rangeEndMs = useMemo(
    () => (range ? Date.parse(`${range.to}T23:59:59.999`) : Number.MAX_SAFE_INTEGER),
    [range],
  );

  const fbPostsInRange = useMemo(() => {
    if (!range) return fbPosts;
    return fbPosts.filter((post) => {
      if (!post.publishedAt) return false;
      const ms = Date.parse(post.publishedAt);
      return Number.isFinite(ms) && ms >= rangeStartMs && ms <= rangeEndMs;
    });
  }, [fbPosts, range, rangeStartMs, rangeEndMs]);

  const tiktokVideosInRange = useMemo(() => {
    if (!range) return tiktokVideos;
    return tiktokVideos.filter((video) => {
      if (!video.create_time) return false;
      const ms = video.create_time * 1000;
      return ms >= rangeStartMs && ms <= rangeEndMs;
    });
  }, [tiktokVideos, range, rangeStartMs, rangeEndMs]);

  // Per-platform computed aggregates
  const platformMetrics = useMemo(() => {
    const fbReachFromSummary = Math.max(
      fbPostsSummary?.impressions ?? 0,
      fbPostsSummary?.reach ?? 0,
    );
    const fbReachFromPosts = fbPostsInRange.reduce(
      (sum, p) => sum + (p.impressions ?? p.reach ?? p.views ?? 0),
      0,
    );
    const fbReach = Math.max(
      fbSummary?.totals.reach ?? 0,
      fbReachFromSummary,
      fbReachFromPosts,
    );

    const fbEngFromSummary =
      (fbPostsSummary?.engagements ?? 0) ||
      (fbPostsSummary?.reactions ?? 0) +
        (fbPostsSummary?.comments ?? 0) +
        (fbPostsSummary?.shares ?? 0);
    const fbEngFromOverview =
      (fbSummary?.totals.engagements ?? 0) ||
      (fbSummary?.totals.reactions ?? 0) +
        (fbSummary?.totals.comments ?? 0) +
        (fbSummary?.totals.shares ?? 0);
    const fbEngagements = Math.max(fbEngFromOverview, fbEngFromSummary);

    const fbPostCount =
      fbPostsSummary?.totalPosts ??
      fbSummary?.totals.posts ??
      fbPostsInRange.length;

    const ttViews = tiktokVideosInRange.reduce(
      (sum, v) => sum + (v.view_count ?? 0),
      0,
    );
    const ttEngagements = tiktokVideosInRange.reduce(
      (sum, v) =>
        sum +
        (v.like_count ?? 0) +
        (v.comment_count ?? 0) +
        (v.share_count ?? 0),
      0,
    );

    const ytAnalyticsReady = ytAnalytics?.status === "ready";
    const ytViews =
      ytAnalyticsReady && ytAnalytics?.totals?.views !== undefined
        ? ytAnalytics.totals.views
        : ytVideos.reduce((sum, v) => sum + parseNum(v.views), 0);
    const ytEngagements =
      ytAnalyticsReady && ytAnalytics?.totals
        ? (ytAnalytics.totals.likes ?? 0) +
          (ytAnalytics.totals.comments ?? 0) +
          (ytAnalytics.totals.shares ?? 0)
        : ytVideos.reduce(
            (sum, v) => sum + parseNum(v.likes) + parseNum(v.comments),
            0,
          );

    const fbConnectedCount = Math.max(
      fbPages.length,
      cskhAll.accounts.filter((a) => a.source === "FACEBOOK").length,
    );
    const zaloConnectedCount = cskhAll.accounts.filter(
      (a) => a.source === "ZALO",
    ).length;

    return {
      facebook: {
        channels: fbConnectedCount,
        contentCount: fbPostCount,
        reachViews: fbReach,
        engagements: fbEngagements,
        conversations: cskhFb.totalAll,
        unread: cskhFb.unreadTotal,
        unanswered: cskhFb.unansweredTotal,
      },
      tiktok: {
        channels: tiktokAccounts.length,
        contentCount: tiktokVideosInRange.length,
        reachViews: ttViews,
        engagements: ttEngagements,
        followers: tiktokAccounts.reduce(
          (sum, a) => sum + (a.followerCount ?? 0),
          0,
        ),
      },
      youtube: {
        channels: ytChannels.length,
        contentCount: ytVideos.length,
        reachViews: ytViews,
        engagements: ytEngagements,
        watchHours:
          ytAnalyticsReady && ytAnalytics?.totals?.estimatedMinutesWatched
            ? Math.round(ytAnalytics.totals.estimatedMinutesWatched / 6) / 10
            : null,
      },
      zalo: {
        channels: zaloConnectedCount,
        conversations: cskhZalo.totalAll,
        unread: cskhZalo.unreadTotal,
        unanswered: cskhZalo.unansweredTotal,
      },
    };
  }, [
    fbSummary,
    fbPostsSummary,
    fbPostsInRange,
    fbPages.length,
    tiktokAccounts,
    tiktokVideosInRange,
    ytChannels.length,
    ytAnalytics,
    ytVideos,
    cskhAll.accounts,
    cskhFb,
    cskhZalo,
  ]);

  // Filtered top KPIs according to selected platform pill
  const kpis = useMemo(() => {
    const m = platformMetrics;
    const includeFb = platform === "all" || platform === "facebook";
    const includeTt = platform === "all" || platform === "tiktok";
    const includeYt = platform === "all" || platform === "youtube";
    const includeZalo = platform === "all" || platform === "zalo";

    const reachViews =
      (includeFb ? m.facebook.reachViews : 0) +
      (includeTt ? m.tiktok.reachViews : 0) +
      (includeYt ? m.youtube.reachViews : 0);

    const engagements =
      (includeFb ? m.facebook.engagements : 0) +
      (includeTt ? m.tiktok.engagements : 0) +
      (includeYt ? m.youtube.engagements : 0);

    const conversations =
      platform === "all"
        ? cskhAll.totalAll
        : (includeFb ? m.facebook.conversations : 0) +
          (includeZalo ? m.zalo.conversations : 0);

    const unread =
      platform === "all"
        ? cskhAll.unreadTotal
        : (includeFb ? m.facebook.unread : 0) +
          (includeZalo ? m.zalo.unread : 0);

    const unanswered =
      platform === "all"
        ? cskhAll.unansweredTotal
        : (includeFb ? m.facebook.unanswered : 0) +
          (includeZalo ? m.zalo.unanswered : 0);

    const channels =
      (includeFb ? m.facebook.channels : 0) +
      (includeZalo ? m.zalo.channels : 0) +
      (includeTt ? m.tiktok.channels : 0) +
      (includeYt ? m.youtube.channels : 0);

    return {
      reachViews,
      engagements,
      conversations,
      unread,
      unanswered,
      channels,
    };
  }, [platform, platformMetrics, cskhAll]);

  // Daily trend combining FB overview + post activity, YouTube analytics, and TikTok videos
  const dailyTrendData = useMemo(() => {
    const fbDailyMap = new Map(
      (fbSummary?.daily ?? []).map((row) => [row.date.slice(0, 10), row]),
    );
    const fbPostDailyMap = new Map<string, { reachViews: number; engagements: number }>();
    for (const p of fbPostsInRange) {
      if (!p.publishedAt) continue;
      const day = p.publishedAt.slice(0, 10);
      const existing = fbPostDailyMap.get(day) ?? { reachViews: 0, engagements: 0 };
      existing.reachViews += p.impressions ?? p.reach ?? p.views ?? 0;
      existing.engagements +=
        p.engagements ?? (p.reactions ?? 0) + (p.comments ?? 0) + (p.shares ?? 0);
      fbPostDailyMap.set(day, existing);
    }

    const ytDailyMap = new Map(
      (ytAnalytics?.rows ?? []).map((row) => [row.day.slice(0, 10), row]),
    );
    const ttDailyMap = new Map<string, { views: number; engagements: number }>();
    for (const v of tiktokVideosInRange) {
      if (!v.create_time) continue;
      const day = toIsoDate(new Date(v.create_time * 1000));
      const existing = ttDailyMap.get(day) ?? { views: 0, engagements: 0 };
      existing.views += v.view_count ?? 0;
      existing.engagements +=
        (v.like_count ?? 0) + (v.comment_count ?? 0) + (v.share_count ?? 0);
      ttDailyMap.set(day, existing);
    }

    let axisDates: string[];
    if (range) {
      axisDates = range.dates;
    } else {
      const activeSet = new Set<string>();
      for (const [day, row] of fbDailyMap.entries()) {
        if (
          (row.reach ?? 0) > 0 ||
          (row.engagements ?? 0) > 0 ||
          row.comments > 0 ||
          row.shares > 0 ||
          row.posts > 0
        ) {
          activeSet.add(day);
        }
      }
      for (const day of fbPostDailyMap.keys()) activeSet.add(day);
      for (const [day, row] of ytDailyMap.entries()) {
        if ((row.views ?? 0) > 0 || (row.likes ?? 0) > 0 || (row.comments ?? 0) > 0) {
          activeSet.add(day);
        }
      }
      for (const day of ttDailyMap.keys()) activeSet.add(day);
      axisDates = Array.from(activeSet).sort().slice(-90);
    }

    return axisDates.map((date) => {
      const fb = fbDailyMap.get(date);
      const fbPost = fbPostDailyMap.get(date);
      const yt = ytDailyMap.get(date);
      const tt = ttDailyMap.get(date);

      const fbReachDay = Math.max(fb?.reach ?? 0, fbPost?.reachViews ?? 0);
      const fbEngDay = Math.max(
        fb?.engagements ?? 0,
        (fb?.reactions ?? 0) + (fb?.comments ?? 0) + (fb?.shares ?? 0),
        fbPost?.engagements ?? 0,
      );
      const fbActivity =
        compareMetric === "reachViews" ? fbReachDay : fbEngDay;

      const ytActivity =
        compareMetric === "reachViews"
          ? (yt?.views ?? 0)
          : (yt?.likes ?? 0) + (yt?.comments ?? 0) + (yt?.shares ?? 0);
      const ttActivity =
        compareMetric === "reachViews"
          ? (tt?.views ?? 0)
          : (tt?.engagements ?? 0);

      return {
        date,
        label: formatShortDate(date),
        facebook: fbActivity,
        youtube: ytActivity,
        tiktok: ttActivity,
      };
    });
  }, [fbSummary, fbPostsInRange, ytAnalytics, tiktokVideosInRange, range, compareMetric]);

  const hasTrendData = useMemo(
    () =>
      dailyTrendData.some(
        (row) => row.facebook > 0 || row.youtube > 0 || row.tiktok > 0,
      ),
    [dailyTrendData],
  );

  const comparisonBarData = useMemo(
    () => [
      {
        key: "facebook" as const,
        name: "Facebook",
        value:
          compareMetric === "reachViews"
            ? platformMetrics.facebook.reachViews
            : platformMetrics.facebook.engagements,
        color: PLATFORM_COLORS.facebook,
      },
      {
        key: "tiktok" as const,
        name: "TikTok",
        value:
          compareMetric === "reachViews"
            ? platformMetrics.tiktok.reachViews
            : platformMetrics.tiktok.engagements,
        color: PLATFORM_COLORS.tiktok,
      },
      {
        key: "youtube" as const,
        name: "YouTube",
        value:
          compareMetric === "reachViews"
            ? platformMetrics.youtube.reachViews
            : platformMetrics.youtube.engagements,
        color: PLATFORM_COLORS.youtube,
      },
    ],
    [platformMetrics, compareMetric],
  );

  // Unified Top 10 content across FB, TikTok, YouTube
  const topContent = useMemo(() => {
    const items: TopContentItem[] = [];

    if (platform === "all" || platform === "facebook") {
      for (const p of fbPostsInRange) {
        const eng =
          p.engagements ??
          (p.reactions ?? 0) + (p.comments ?? 0) + (p.shares ?? 0);
        items.push({
          key: `fb-${p.id}`,
          platform: "facebook",
          channelName: p.page?.pageName ?? p.pageId,
          title: p.message?.trim() || "(Bài viết không có nội dung chữ)",
          url: p.permalink ?? null,
          publishedAt: p.publishedAt,
          reachViews: p.impressions ?? p.reach ?? p.views ?? 0,
          engagements: eng,
        });
      }
    }

    if (platform === "all" || platform === "tiktok") {
      for (const v of tiktokVideosInRange) {
        const eng =
          (v.like_count ?? 0) + (v.comment_count ?? 0) + (v.share_count ?? 0);
        items.push({
          key: `tt-${v.id}`,
          platform: "tiktok",
          channelName: v.account.displayName || v.account.username || "TikTok",
          title: v.title?.trim() || v.video_description?.trim() || "(Video TikTok)",
          url: v.share_url ?? null,
          publishedAt: v.create_time
            ? new Date(v.create_time * 1000).toISOString()
            : null,
          reachViews: v.view_count ?? 0,
          engagements: eng,
        });
      }
    }

    if (platform === "all" || platform === "youtube") {
      for (const v of ytVideos) {
        items.push({
          key: `yt-${v.id}`,
          platform: "youtube",
          channelName: v.channelTitle,
          title: v.title,
          url: `https://www.youtube.com/watch?v=${v.id}`,
          publishedAt: v.publishedAt,
          reachViews: parseNum(v.views),
          engagements: parseNum(v.likes) + parseNum(v.comments),
        });
      }
    }

    const needle = searchQuery.trim().toLocaleLowerCase("vi");
    const filtered = needle
      ? items.filter((item) =>
          `${item.title} ${item.channelName}`.toLocaleLowerCase("vi").includes(needle),
        )
      : items;

    return filtered
      .sort((a, b) =>
        topSort === "reachViews"
          ? b.reachViews - a.reachViews || b.engagements - a.engagements
          : b.engagements - a.engagements || b.reachViews - a.reachViews,
      )
      .slice(0, 10);
  }, [platform, fbPostsInRange, tiktokVideosInRange, ytVideos, topSort, searchQuery]);

  const periodRangeLabel = range
    ? `${formatShortDate(range.from)} – ${formatShortDate(range.to)}`
    : "Toàn thời gian";

  const handleExportCsv = () => {
    const rows: Array<Array<string | number>> = [
      [
        "Báo cáo đa kênh Martech100",
        range ? `Kỳ: ${range.from} đến ${range.to}` : "Kỳ: Toàn thời gian",
      ],
      [],
      [
        "Nền tảng",
        "Kênh kết nối",
        "Nội dung trong kỳ",
        "Tiếp cận / Lượt xem",
        "Tương tác",
        "Hội thoại CSKH",
        "Chưa đọc",
        "Chờ phản hồi",
      ],
      [
        "Facebook",
        platformMetrics.facebook.channels,
        platformMetrics.facebook.contentCount,
        platformMetrics.facebook.reachViews,
        platformMetrics.facebook.engagements,
        platformMetrics.facebook.conversations,
        platformMetrics.facebook.unread,
        platformMetrics.facebook.unanswered,
      ],
      [
        "TikTok",
        platformMetrics.tiktok.channels,
        platformMetrics.tiktok.contentCount,
        platformMetrics.tiktok.reachViews,
        platformMetrics.tiktok.engagements,
        0,
        0,
        0,
      ],
      [
        "YouTube",
        platformMetrics.youtube.channels,
        platformMetrics.youtube.contentCount,
        platformMetrics.youtube.reachViews,
        platformMetrics.youtube.engagements,
        0,
        0,
        0,
      ],
      [
        "Zalo",
        platformMetrics.zalo.channels,
        0,
        0,
        0,
        platformMetrics.zalo.conversations,
        platformMetrics.zalo.unread,
        platformMetrics.zalo.unanswered,
      ],
      [],
      ["Top nội dung hiệu quả nhất"],
      ["Nền tảng", "Kênh", "Tiêu đề", "Tiếp cận / Lượt xem", "Tương tác", "Liên kết"],
      ...topContent.map((item) => [
        PLATFORM_LABELS[item.platform],
        item.channelName,
        item.title.replace(/\s+/g, " ").slice(0, 140),
        item.reachViews,
        item.engagements,
        item.url ?? "",
      ]),
    ];

    const csv =
      "\uFEFF" +
      rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = range
      ? `bao-cao-da-kenh-${range.from}-${range.to}.csv`
      : `bao-cao-da-kenh-tat-ca-${toIsoDate(new Date())}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const platformSummaryRows = [
    {
      id: "facebook" as const,
      name: "Facebook",
      subtitle: "Fanpage & Messenger",
      channels: platformMetrics.facebook.channels,
      volumeLabel: `${numFmt.format(platformMetrics.facebook.contentCount)} bài viết`,
      primaryLabel: compactNum(platformMetrics.facebook.reachViews),
      primarySub: "Tiếp cận",
      secondaryLabel: compactNum(platformMetrics.facebook.engagements),
      secondarySub: "Tương tác",
      href: "/workspace/facebook",
    },
    {
      id: "tiktok" as const,
      name: "TikTok",
      subtitle: "OAuth & Công khai",
      channels: platformMetrics.tiktok.channels,
      volumeLabel: `${numFmt.format(platformMetrics.tiktok.contentCount)} video`,
      primaryLabel: compactNum(platformMetrics.tiktok.reachViews),
      primarySub: "Lượt xem",
      secondaryLabel: compactNum(platformMetrics.tiktok.engagements),
      secondarySub: "Tim / BL / Chia sẻ",
      href: "/workspace/tiktok/reports",
    },
    {
      id: "youtube" as const,
      name: "YouTube",
      subtitle: "Video & Shorts",
      channels: platformMetrics.youtube.channels,
      volumeLabel: `${numFmt.format(platformMetrics.youtube.contentCount)} video`,
      primaryLabel: compactNum(platformMetrics.youtube.reachViews),
      primarySub: "Lượt xem",
      secondaryLabel:
        platformMetrics.youtube.watchHours !== null
          ? `${compactNum(platformMetrics.youtube.watchHours)} giờ`
          : compactNum(platformMetrics.youtube.engagements),
      secondarySub:
        platformMetrics.youtube.watchHours !== null ? "Giờ xem" : "Tương tác",
      href: "/workspace/youtube",
    },
    {
      id: "zalo" as const,
      name: "Zalo",
      subtitle: "CSKH Cá nhân & Nhóm",
      channels: platformMetrics.zalo.channels,
      volumeLabel: `${numFmt.format(platformMetrics.zalo.conversations)} hội thoại`,
      primaryLabel: numFmt.format(platformMetrics.zalo.unread),
      primarySub: "Chưa đọc",
      secondaryLabel: numFmt.format(platformMetrics.zalo.unanswered),
      secondarySub: "Chờ phản hồi",
      href: "/workspace/zalo/reports",
    },
  ];

  const visibleSummaryRows =
    platform === "all"
      ? platformSummaryRows
      : platformSummaryRows.filter((row) => row.id === platform);

  const fbAccounts = cskhAll.accounts.filter((a) => a.source === "FACEBOOK");
  const zaloAccounts = cskhAll.accounts.filter((a) => a.source === "ZALO");

  return (
    <DashboardShell
      platform="omnichannel"
      activeItem="omnichannel-reports"
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Tìm bài viết hoặc kênh trong báo cáo..."
      mobileTitle="Báo cáo đa kênh"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-5 pb-10 sm:px-6">
        {/* Header */}
        <section className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[22px] font-bold tracking-tight text-slate-950 sm:text-[26px] dark:text-white">
                Báo cáo đa kênh
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 shadow-xs dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200">
                <LuLayers className="h-3.5 w-3.5 text-blue-500" />
                All Channels
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Tổng hợp hiệu quả nội dung và chăm sóc khách hàng trên Facebook,
              Zalo, TikTok và YouTube ({periodRangeLabel}).
              {lastUpdated ? ` Cập nhật ${lastUpdated}.` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200/80 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
              {(
                [
                  { id: "7", label: "7 ngày" },
                  { id: "28", label: "28 ngày" },
                  { id: "90", label: "90 ngày" },
                  { id: "all", label: "Tất cả" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setPeriod(option.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    period === option.id
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadAll(undefined, true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LuRefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Làm mới
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
            >
              <LuDownload className="h-3.5 w-3.5" />
              Xuất CSV
            </button>
          </div>
        </section>

        {/* Platform Filter Pills */}
        <section className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "all", label: "Tất cả nền tảng" },
              { id: "facebook", label: "Facebook" },
              { id: "zalo", label: "Zalo" },
              { id: "tiktok", label: "TikTok" },
              { id: "youtube", label: "YouTube" },
            ] as const
          ).map((item) => {
            const active = platform === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPlatform(item.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-blue-500/40 bg-blue-600 text-white shadow-xs"
                    : "border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {item.id !== "all" ? (
                  <PlatformIcon icon={item.id} className="h-4 w-4" />
                ) : null}
                {item.label}
              </button>
            );
          })}
        </section>

        {warnings.length > 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertIcon className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              Một số nguồn dữ liệu tạm chưa phản hồi ({warnings.join(", ")}).
              Các kênh còn lại vẫn đang hiển thị bình thường.
            </span>
          </div>
        ) : null}

        {/* 4 KPI Cards */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className={`${inboxUi.panel} p-4`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tiếp cận / Lượt xem
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <LuEye className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
              {loading ? "—" : compactNum(kpis.reachViews)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Facebook Reach + TikTok & YouTube Views
            </p>
          </div>

          <div className={`${inboxUi.panel} p-4`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Tổng tương tác
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <LuFlame className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
              {loading ? "—" : compactNum(kpis.engagements)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {period === "all"
                ? "Lượt thích, bình luận & chia sẻ toàn thời gian"
                : `Lượt thích, bình luận & chia sẻ trong ${period} ngày`}
            </p>
          </div>

          <div className={`${inboxUi.panel} p-4`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Hội thoại CSKH
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
                <LuMessageSquare className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
              {loading ? "—" : numFmt.format(kpis.conversations)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                {numFmt.format(kpis.unread)} chưa đọc
              </span>
              {" · "}
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                {numFmt.format(kpis.unanswered)} chờ phản hồi
              </span>
            </p>
          </div>

          <div className={`${inboxUi.panel} p-4`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Kênh đang kết nối
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <LuActivity className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
              {loading ? "—" : numFmt.format(kpis.channels)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              FB {platformMetrics.facebook.channels} · Zalo{" "}
              {platformMetrics.zalo.channels} · TikTok{" "}
              {platformMetrics.tiktok.channels} · YT{" "}
              {platformMetrics.youtube.channels}
            </p>
          </div>
        </section>

        {/* Charts Row */}
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Daily Multi-Channel Trend */}
          <div className={`${inboxUi.panel} p-5 xl:col-span-7`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                  Xu hướng hoạt động theo ngày
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {period === "all"
                    ? "Biến động theo ngày của Facebook, YouTube và TikTok trên toàn thời gian"
                    : `Biến động theo ngày của Facebook, YouTube và TikTok trong ${period} ngày gần nhất`}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setCompareMetric("reachViews")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    compareMetric === "reachViews"
                      ? "bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-300"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  Lượt xem / Tiếp cận
                </button>
                <button
                  type="button"
                  onClick={() => setCompareMetric("engagements")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    compareMetric === "engagements"
                      ? "bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-300"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  }`}
                >
                  Tương tác
                </button>
              </div>
            </div>

            {loading ? (
              <div className="mt-5 h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
            ) : hasTrendData ? (
              <div className="mt-5 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={dailyTrendData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="omniFb" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="omniYt" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#EF4444" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#EF4444" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="omniTt" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#14B8A6" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#14B8A6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="4 5"
                      stroke="rgba(148,163,184,0.22)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => compactNum(Number(v))}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid rgba(148,163,184,0.25)",
                        background: "#0f172a",
                        color: "#f8fafc",
                        fontSize: 12,
                      }}
                      formatter={(val, name) => [
                        numFmt.format(Number(val ?? 0)),
                        name === "facebook"
                          ? "Facebook"
                          : name === "youtube"
                            ? "YouTube"
                            : "TikTok",
                      ]}
                    />
                    {(platform === "all" || platform === "facebook") && (
                      <Area
                        type="monotone"
                        dataKey="facebook"
                        stroke="#2563EB"
                        strokeWidth={2}
                        fill="url(#omniFb)"
                      />
                    )}
                    {(platform === "all" || platform === "youtube") && (
                      <Area
                        type="monotone"
                        dataKey="youtube"
                        stroke="#EF4444"
                        strokeWidth={2}
                        fill="url(#omniYt)"
                      />
                    )}
                    {(platform === "all" || platform === "tiktok") && (
                      <Area
                        type="monotone"
                        dataKey="tiktok"
                        stroke="#14B8A6"
                        strokeWidth={2}
                        fill="url(#omniTt)"
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-5 flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center dark:border-slate-800">
                <LuActivity className="h-7 w-7 text-slate-400" />
                <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Chưa có dữ liệu phát sinh theo ngày trong kỳ đã chọn.
                </p>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                Facebook
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                YouTube
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
                TikTok
              </span>
            </div>
          </div>

          {/* 3-Platform Comparison Bar Chart */}
          <div className={`${inboxUi.panel} p-5 xl:col-span-5`}>
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">
              So sánh hiệu quả theo nền tảng
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {compareMetric === "reachViews"
                ? "Tổng Tiếp cận / Lượt xem giữa các kênh nội dung"
                : "Tổng lượt tương tác giữa các kênh nội dung"}
            </p>

            {loading ? (
              <div className="mt-5 h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
            ) : (
              <div className="mt-5 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparisonBarData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="4 5"
                      stroke="rgba(148,163,184,0.22)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 12, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => compactNum(Number(v))}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(148,163,184,0.08)" }}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid rgba(148,163,184,0.25)",
                        background: "#0f172a",
                        color: "#f8fafc",
                        fontSize: 12,
                      }}
                      formatter={(val) => [
                        numFmt.format(Number(val ?? 0)),
                        compareMetric === "reachViews"
                          ? "Tiếp cận / Lượt xem"
                          : "Tương tác",
                      ]}
                    />
                    <Bar dataKey="value" radius={[10, 10, 4, 4]} maxBarSize={56}>
                      {comparisonBarData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        {/* 4-Platform Summary Table */}
        <section className={`${inboxUi.panel} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                Tổng hợp theo từng nền tảng
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Nhấn vào từng dòng để mở báo cáo chuyên sâu của nền tảng tương
                ứng.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                  <th className="px-5 py-3">Nền tảng</th>
                  <th className="px-4 py-3 text-right">Kênh kết nối</th>
                  <th className="px-4 py-3 text-right">Khối lượng</th>
                  <th className="px-4 py-3 text-right">Chỉ số chính</th>
                  <th className="px-4 py-3 text-right">Chỉ số phụ</th>
                  <th className="px-5 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {visibleSummaryRows.map((row) => (
                  <tr
                    key={row.id}
                    className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <PlatformIcon icon={row.id} className="h-7 w-7 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-950 dark:text-white">
                            {row.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {row.subtitle}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {loading ? "—" : numFmt.format(row.channels)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-slate-700 dark:text-slate-300">
                      {loading ? "—" : row.volumeLabel}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="font-semibold tabular-nums text-slate-950 dark:text-white">
                        {loading ? "—" : row.primaryLabel}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.primarySub}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="font-semibold tabular-nums text-slate-950 dark:text-white">
                        {loading ? "—" : row.secondaryLabel}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.secondarySub}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        href={row.href}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 px-2.5 py-1.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-blue-500/10"
                      >
                        Xem chi tiết
                        <LuArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom Grid: Top 10 Content + CSKH Summary */}
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Top 10 Content */}
          <div className={`${inboxUi.panel} overflow-hidden xl:col-span-8`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                  Top 10 nội dung hiệu quả nhất
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {period === "all"
                    ? "Xếp hạng bài viết & video tốt nhất toàn thời gian"
                    : `Xếp hạng bài viết & video tốt nhất trong ${period} ngày qua`}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setTopSort("reachViews")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    topSort === "reachViews"
                      ? "bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-300"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  Lượt xem / Tiếp cận
                </button>
                <button
                  type="button"
                  onClick={() => setTopSort("engagements")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    topSort === "engagements"
                      ? "bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-300"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  Tương tác
                </button>
              </div>
            </div>

            {loading ? (
              <div className="space-y-2.5 p-5">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60"
                  />
                ))}
              </div>
            ) : topContent.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Chưa có bài viết hoặc video nào trong khoảng thời gian này.
                </p>
                <Link
                  href="/omnichannel/posts?tab=compose"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Đăng bài đa kênh
                  <LuArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                {topContent.map((item, idx) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {idx + 1}
                    </span>
                    <PlatformIcon icon={item.platform} className="h-5 w-5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {item.channelName}
                        {item.publishedAt
                          ? ` · ${formatShortDate(item.publishedAt)}`
                          : ""}
                      </p>
                    </div>
                    <div className="hidden shrink-0 text-right sm:block">
                      <div className="text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                        {compactNum(item.reachViews)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Xem / Tiếp cận
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {compactNum(item.engagements)}
                      </div>
                      <div className="text-[10px] text-slate-400">Tương tác</div>
                    </div>
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Mở bài viết gốc"
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                      >
                        <LuExternalLink className="h-4 w-4" />
                      </a>
                    ) : (
                      <span className="w-7" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CSKH Summary Card (Facebook + Zalo) */}
          <div className={`${inboxUi.panel} flex flex-col p-5 xl:col-span-4`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-white">
                  Hiệu suất CSKH đa kênh
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Hộp thư hợp nhất Facebook & Zalo
                </p>
              </div>
              <Link
                href="/omnichannel"
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                Mở hộp thư
              </Link>
            </div>

            <div className="mt-4 space-y-3">
              {/* Facebook CSKH row */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <PlatformIcon icon="facebook" className="h-4 w-4" />
                    Facebook Messenger
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    {fbAccounts.length} trang
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                      {numFmt.format(platformMetrics.facebook.conversations)}
                    </div>
                    <div className="text-[10px] text-slate-500">Hội thoại</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {numFmt.format(platformMetrics.facebook.unread)}
                    </div>
                    <div className="text-[10px] text-slate-500">Chưa đọc</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {numFmt.format(platformMetrics.facebook.unanswered)}
                    </div>
                    <div className="text-[10px] text-slate-500">Chờ trả lời</div>
                  </div>
                </div>
              </div>

              {/* Zalo CSKH row */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <PlatformIcon icon="zalo" className="h-4 w-4" />
                    Zalo Inbox
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    {zaloAccounts.length} tài khoản
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-slate-950 dark:text-white">
                      {numFmt.format(platformMetrics.zalo.conversations)}
                    </div>
                    <div className="text-[10px] text-slate-500">Hội thoại</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {numFmt.format(platformMetrics.zalo.unread)}
                    </div>
                    <div className="text-[10px] text-slate-500">Chưa đọc</div>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-slate-900">
                    <div className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {numFmt.format(platformMetrics.zalo.unanswered)}
                    </div>
                    <div className="text-[10px] text-slate-500">Chờ trả lời</div>
                  </div>
                </div>
              </div>

              {/* Top Active Fanpages */}
              {fbSummary?.topPages && fbSummary.topPages.length > 0 ? (
                <div className="pt-2">
                  <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Fanpage hoạt động nổi bật
                  </p>
                  <div className="space-y-2">
                    {fbSummary.topPages.slice(0, 4).map((page) => (
                      <div
                        key={page.pageId}
                        className="flex items-center gap-2.5 rounded-xl border border-slate-200/70 px-3 py-2 dark:border-slate-800"
                      >
                        <FacebookPageAvatar
                          pageId={page.pageId}
                          name={page.pageName}
                          pictureUrl={page.avatarUrl}
                          className="h-7 w-7 text-[11px]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {page.pageName}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {page.posts} bài · {page.comments} BL ·{" "}
                            {page.newConversations} inbox mới
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
