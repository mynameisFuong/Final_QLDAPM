"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Film,
  Heart,
  Info,
  MessageCircle,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  ThumbsDown,
  Users,
  Video,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch, ApiError } from "@/lib/api-client";
import { loadYouTubeChannelDirectory } from "./channel-directory";
import { syncYouTubeReport } from "./report-sync";
import {
  choiceFilterCodec,
  textFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import {
  VideoPageHeader,
  VideoPeriodFilter,
  VideoStatGrid,
  addDaysIso,
  computePeriodRange,
  formatVideoCompact,
  formatVideoDate,
  formatVideoDateTime,
  formatVideoNumber,
  todayIsoDate,
  videoUi,
  type VideoPeriodValue,
} from "@/app/workspace/video-shared";
import {
  downloadAnalyticsReport,
  type AnalyticsResponse,
} from "./analytics-dashboard";
import type { YouTubeChannel } from "./youtube-types";

type ReportVideo = {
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

type MetricKey = "views" | "watchTime" | "subscribers";
const PERIOD_CODEC = choiceFilterCodec<VideoPeriodValue>([
  "7",
  "30",
  "90",
  "custom",
]);
const METRIC_CODEC = choiceFilterCodec<MetricKey>([
  "views",
  "watchTime",
  "subscribers",
]);

function metricValue(
  row: NonNullable<AnalyticsResponse["rows"]>[number],
  metric: MetricKey,
) {
  if (metric === "views") return row.views;
  if (metric === "watchTime") {
    return row.estimatedMinutesWatched === undefined
      ? null
      : Math.round(row.estimatedMinutesWatched / 6) / 10;
  }
  return row.subscribersGained === undefined ||
    row.subscribersLost === undefined
    ? null
    : row.subscribersGained - row.subscribersLost;
}

export function YouTubeReportsDashboard() {
  const t = useTranslations("workspaceYoutube");
  const today = todayIsoDate();

  const [channelId, setChannelId] = useUrlFilterState(
    "channel",
    "all",
    textFilterCodec,
  );
  const [period, setPeriod] = useUrlFilterState<VideoPeriodValue>(
    "period",
    "30",
    PERIOD_CODEC,
  );
  const [customFrom, setCustomFrom] = useUrlFilterState(
    "from",
    addDaysIso(today, -29),
    textFilterCodec,
  );
  const [customTo, setCustomTo] = useUrlFilterState(
    "to",
    today,
    textFilterCodec,
  );
  const [metric, setMetric] = useUrlFilterState<MetricKey>(
    "metric",
    "views",
    METRIC_CODEC,
  );
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);

  const [channels, setChannels] = useState<YouTubeChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [topVideos, setTopVideos] = useState<ReportVideo[]>([]);
  const [videosTotal, setVideosTotal] = useState(0);
  const [videosLoading, setVideosLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(
    () => computePeriodRange(period, customFrom, customTo)!,
    [period, customFrom, customTo],
  );

  const selectedChannel = useMemo(
    () =>
      channelId === "all"
        ? null
        : (channels.find((item) => item.id === channelId) ?? null),
    [channelId, channels],
  );

  const loadChannels = useCallback(
    async (signal?: AbortSignal) => {
      setChannelsLoading(true);
      try {
        const data = await loadYouTubeChannelDirectory(signal);
        if (!signal?.aborted) setChannels(data);
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : t("reports.loadChannelsError"),
          );
        }
      } finally {
        if (!signal?.aborted) setChannelsLoading(false);
      }
    },
    [t],
  );

  const loadReportData = useCallback(
    async (signal?: AbortSignal) => {
      setAnalyticsLoading(true);
      setVideosLoading(true);
      setError(null);

      const analyticsParams = new URLSearchParams();
      analyticsParams.set("channelId", channelId || "all");
      if (period === "custom") {
        analyticsParams.set("from", range.from);
        analyticsParams.set("to", range.to);
      } else {
        analyticsParams.set("days", period);
      }

      const videoParams = new URLSearchParams({
        page: "1",
        sort: "views",
        dateFrom: range.from,
        dateTo: range.to,
      });
      if (channelId && channelId !== "all") {
        videoParams.set("channelId", channelId);
      }
      if (search.trim()) {
        videoParams.set("q", search.trim());
      }

      const [analyticsRes, videosRes] = await Promise.allSettled([
        apiFetch<AnalyticsResponse>(`youtube/analytics?${analyticsParams}`, {
          signal,
        }),
        apiFetch<{ videos?: ReportVideo[]; total?: number }>(
          `youtube/videos?${videoParams}`,
          { signal },
        ),
      ]);

      if (signal?.aborted) return;

      if (analyticsRes.status === "fulfilled") {
        setAnalytics(analyticsRes.value);
      } else {
        setAnalytics(null);
      }

      if (videosRes.status === "fulfilled") {
        setTopVideos((videosRes.value.videos ?? []).slice(0, 10));
        setVideosTotal(videosRes.value.total ?? 0);
      } else {
        setTopVideos([]);
        setVideosTotal(0);
      }

      setAnalyticsLoading(false);
      setVideosLoading(false);
    },
    [channelId, period, range.from, range.to, search],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch YouTube channels on mount
    void loadChannels(controller.signal);
    return () => controller.abort();
  }, [loadChannels]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch YouTube analytics and top videos on filter change
    void loadReportData(controller.signal);
    return () => controller.abort();
  }, [loadReportData]);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const failures = await syncYouTubeReport(channelId, channels);
      await Promise.all([loadChannels(), loadReportData()]);
      if (failures.length) {
        setError(
          t("reports.syncIncomplete", {
            details: failures
              .map(
                (item) =>
                  `${item.channel} (${t(`reports.syncStage.${item.stage}`)})`,
              )
              .join(", "),
          }),
        );
      } else {
        setNotice(t("reports.syncComplete"));
      }
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : t("reports.syncError"),
      );
    } finally {
      setSyncing(false);
    }
  };

  const ready = analytics?.status === "ready";
  const rows = useMemo(
    () => (ready ? (analytics?.rows ?? []) : []),
    [analytics?.rows, ready],
  );
  const totals = ready && rows.length > 0 ? analytics?.totals : undefined;
  const interactionsTotal =
    totals === undefined
      ? null
      : (totals.likes ?? 0) + (totals.comments ?? 0) + (totals.shares ?? 0);
  const watchHours =
    totals?.estimatedMinutesWatched === undefined
      ? null
      : Math.round(totals.estimatedMinutesWatched / 6) / 10;
  const netSubscribers =
    totals?.subscribersGained === undefined ||
    totals?.subscribersLost === undefined
      ? null
      : totals.subscribersGained - totals.subscribersLost;

  const canExport = Boolean(ready && rows.length > 0);

  const metricOptions: Array<{
    key: MetricKey;
    label: string;
    color: string;
  }> = [
    { key: "views", label: t("reports.kpi.views"), color: "#2563EB" },
    { key: "watchTime", label: t("reports.kpi.watchHours"), color: "#7C3AED" },
    {
      key: "subscribers",
      label: t("reports.kpi.netSubscribers"),
      color: "#059669",
    },
  ];
  const activeMetric =
    metricOptions.find((item) => item.key === metric) ?? metricOptions[0];
  const chartData = useMemo(
    () =>
      rows.map((row) => ({ day: row.day, value: metricValue(row, metric) })),
    [metric, rows],
  );
  const hasChartData = chartData.some(
    (item) => item.value !== null && item.value !== 0,
  );

  const analyticsBanner = useMemo(() => {
    if (analyticsLoading || ready) return null;
    if (analytics?.status === "needs_reconnect")
      return t("reports.needsReconnect");
    if (analytics?.status === "api_not_enabled_or_denied")
      return t("reports.apiDenied");
    if (analytics?.status === "unavailable") return t("reports.unavailable");
    return t("reports.needsConnection");
  }, [analytics?.status, analyticsLoading, ready, t]);

  const engagementItems = [
    {
      label: t("reports.kpi.likes"),
      value: totals?.likes,
      icon: Heart,
      color: "bg-emerald-500",
      track: "bg-emerald-100 dark:bg-emerald-500/15",
    },
    {
      label: t("reports.kpi.dislikes"),
      value: totals?.dislikes,
      icon: ThumbsDown,
      color: "bg-rose-500",
      track: "bg-rose-100 dark:bg-rose-500/15",
    },
    {
      label: t("reports.kpi.comments"),
      value: totals?.comments,
      icon: MessageCircle,
      color: "bg-amber-500",
      track: "bg-amber-100 dark:bg-amber-500/15",
    },
    {
      label: t("reports.kpi.shares"),
      value: totals?.shares,
      icon: Share2,
      color: "bg-cyan-500",
      track: "bg-cyan-100 dark:bg-cyan-500/15",
    },
  ];
  const maxEngagement = Math.max(
    1,
    ...engagementItems.map((item) => item.value ?? 0),
  );

  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("reports.searchPlaceholder")}
      mobileTitle={t("reports.title")}
    >
      <main id="main-content" className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        {/* Tier 1: Unified Header */}
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.reports") },
          ]}
          title={t("reports.title")}
          description={t("reports.description")}
          actions={
            <>
              <button
                type="button"
                onClick={() => void handleSync()}
                disabled={syncing || channelsLoading}
                className={`${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? t("common.syncing") : t("common.sync")}
              </button>

              <button
                type="button"
                disabled={!canExport}
                onClick={() => {
                  if (analytics) {
                    downloadAnalyticsReport(
                      analytics,
                      selectedChannel?.title ?? t("common.allChannels"),
                      channelId || "all",
                    );
                  }
                }}
                className={`${videoUi.primaryButton} ${videoUi.focusRing}`}
              >
                <Download className="h-4 w-4" />
                {t("common.exportExcel")}
              </button>
            </>
          }
        />

        <section
          aria-label="Bộ lọc báo cáo YouTube"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-app-border bg-app-surface p-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
        >
          <span className="relative inline-flex shrink-0 items-center">
            <select
              aria-label={t("reports.selectChannel")}
              value={channelId}
              onChange={(event) => setChannelId(event.target.value)}
              disabled={channelsLoading}
              className={`h-9 max-w-[240px] appearance-none pl-3 pr-8 text-[13px] font-medium ${videoUi.input}`}
            >
              <option value="all">{t("common.allChannels")}</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-app-ink-muted" aria-hidden="true" />
          </span>

          <VideoPeriodFilter
            period={period}
            from={customFrom}
            to={customTo}
            onPeriodChange={setPeriod}
            onFromChange={setCustomFrom}
            onToChange={setCustomTo}
          />
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            {error}
          </div>
        )}
        {notice && !error && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
          >
            {notice}
          </div>
        )}
        {analyticsBanner && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
            <span className="inline-flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0" />
              {analyticsBanner}
            </span>
            <Link
              href="/platforms/connections?platform=youtube&manage=youtube"
              className="font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
            >
              {t("common.goToAccounts")} →
            </Link>
          </div>
        )}

        {/* Tier 2: Unified Single-Row KPI Grid */}
        <VideoStatGrid
          loading={analyticsLoading && videosLoading}
          items={[
            {
              label: t("reports.kpi.views"),
              value: totals?.views ?? null,
              icon: Eye,
              tone: "blue",
            },
            {
              label: t("reports.kpi.watchHours"),
              value: watchHours,
              icon: Clock,
              tone: "violet",
            },
            {
              label: t("reports.kpi.interactions"),
              value: interactionsTotal,
              icon: Heart,
              tone: "emerald",
            },
            {
              label: t("reports.kpi.dislikes"),
              value: totals?.dislikes ?? null,
              icon: ThumbsDown,
              tone: "rose",
            },
            {
              label: t("reports.kpi.netSubscribers"),
              value: netSubscribers,
              displayValue:
                netSubscribers === null
                  ? "—"
                  : `${netSubscribers > 0 ? "+" : ""}${formatVideoCompact(netSubscribers)}`,
              icon: Users,
              tone: "cyan",
            },
            {
              label: t("reports.kpi.videosInPeriod"),
              value: videosTotal,
              icon: Film,
              tone: "amber",
            },
          ]}
        />

        {/* Tier 3: 2-Column Charts (2 : 1) */}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
          <section className={`${videoUi.card} min-w-0 p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
                  {t("reports.trendTitle")}
                </h2>
                <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                  {t("reports.trendSubtitle")} · {formatVideoDate(range.from)} –{" "}
                  {formatVideoDate(range.to)}
                  {analytics?.lastSyncedAt &&
                    ` · Đồng bộ ${formatVideoDateTime(analytics.lastSyncedAt)}`}
                </p>
              </div>
              <div
                className={`inline-flex rounded-xl p-0.5 ${videoUi.inset}`}
                role="group"
                aria-label={t("reports.selectMetric")}
              >
                {metricOptions.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={metric === option.key}
                    onClick={() => setMetric(option.key)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      metric === option.key
                        ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
                        : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {analyticsLoading ? (
              <div className="mt-5 h-72 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
            ) : hasChartData ? (
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id={`yt-report-${metric}`}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor={activeMetric.color}
                          stopOpacity={0.26}
                        />
                        <stop
                          offset="100%"
                          stopColor={activeMetric.color}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="rgba(148,163,184,0.18)"
                      strokeDasharray="4 6"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="day"
                      tickFormatter={(v: string) =>
                        v.slice(5).split("-").reverse().join("/")
                      }
                      tick={{ fontSize: 11, fill: "#7D8DA6" }}
                      minTickGap={20}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#7D8DA6" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => formatVideoCompact(Number(v))}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid rgba(120,160,220,0.22)",
                        background: "#0F1E36",
                        color: "#EEF4FC",
                      }}
                      formatter={(v) => [
                        formatVideoNumber(Number(v ?? 0)),
                        activeMetric.label,
                      ]}
                      labelFormatter={(v) =>
                        `Ngày ${String(v).split("-").reverse().join("/")}`
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={activeMetric.color}
                      strokeWidth={2.5}
                      fill={`url(#yt-report-${metric})`}
                      connectNulls={false}
                      activeDot={{ r: 5 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-5 flex h-72 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#DCE4F0] text-center dark:border-[rgba(120,160,220,0.2)]">
                <BarChart3 className={`h-8 w-8 ${videoUi.textMuted}`} />
                <p className={`text-sm font-semibold ${videoUi.textPrimary}`}>
                  Chưa có dữ liệu Analytics trong khoảng thời gian này
                </p>
                <p className={`max-w-sm text-xs ${videoUi.textMuted}`}>
                  Bấm “Đồng bộ” để cập nhật chỉ số mới nhất từ YouTube
                  Analytics.
                </p>
              </div>
            )}
          </section>

          <section className={`${videoUi.card} min-w-0 p-5`}>
            <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
              {t("reports.engagementTitle")}
            </h2>
            <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
              {t("reports.engagementSubtitle")}
            </p>
            <div className="mt-6 space-y-5">
              {engagementItems.map(
                ({ label, value, icon: Icon, color, track }) => (
                  <div key={label}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-2 font-medium ${videoUi.textSecondary}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </span>
                      <strong
                        className={`font-bold tabular-nums ${videoUi.textPrimary}`}
                      >
                        {value === undefined ? "—" : formatVideoNumber(value)}
                      </strong>
                    </div>
                    <div
                      className={`h-2 overflow-hidden rounded-full ${track}`}
                    >
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ${color}`}
                        style={{
                          width: value
                            ? `${Math.max(5, (value / maxEngagement) * 100)}%`
                            : "0%",
                        }}
                      />
                    </div>
                  </div>
                ),
              )}
            </div>
          </section>
        </div>

        {/* Tier 4: Top Videos Table */}
        <section className={`${videoUi.card} overflow-hidden`}>
          <div
            className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 ${videoUi.divider}`}
          >
            <div>
              <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
                {t("reports.topVideosTitle")}
              </h2>
              <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                {t("reports.topVideosSubtitle")}
              </p>
            </div>
            <Link
              href={`/workspace/youtube/videos${channelId !== "all" ? `?channel=${encodeURIComponent(channelId)}` : ""}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
            >
              {t("common.viewAll")} ({formatVideoNumber(videosTotal)})
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {videosLoading ? (
            <div className="space-y-3 p-5">
              {[1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]"
                />
              ))}
            </div>
          ) : topVideos.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-5 py-12 text-center">
              <Video className={`h-7 w-7 ${videoUi.textMuted}`} />
              <p className={`text-sm font-medium ${videoUi.textSecondary}`}>
                {t("reports.noTopVideos")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead
                  className={`border-b text-[11px] uppercase tracking-wide ${videoUi.divider} ${videoUi.textMuted}`}
                >
                  <tr>
                    <th className="px-5 py-3 font-semibold">#</th>
                    <th className="px-3 py-3 font-semibold">
                      {t("reports.table.video")}{" "}
                    </th>
                    <th className="px-3 py-3 font-semibold">
                      {t("reports.table.channel")}{" "}
                    </th>
                    <th className="px-3 py-3 font-semibold">
                      {t("reports.table.published")}{" "}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {t("reports.table.views")}{" "}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {t("reports.table.likes")}{" "}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {t("reports.table.comments")}{" "}
                    </th>
                    <th className="px-5 py-3 text-right font-semibold">
                      {t("reports.table.actions")}{" "}
                    </th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${videoUi.divider}`}>
                  {topVideos.map((video, index) => (
                    <tr
                      key={video.id}
                      className="transition hover:bg-[#F7FAFE] dark:hover:bg-white/[0.025]"
                    >
                      <td
                        className={`px-5 py-3 font-bold tabular-nums ${videoUi.textMuted}`}
                      >
                        {index + 1}
                      </td>
                      <td className="max-w-[340px] px-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="relative h-10 w-[72px] shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-white/[0.08]">
                            {video.thumbnail ? (
                              <Image
                                unoptimized
                                src={`/api/youtube/image?url=${encodeURIComponent(video.thumbnail)}`}
                                alt=""
                                fill
                                className="object-cover"
                              />
                            ) : (
                              <Video className="m-auto h-4 w-4 text-slate-400" />
                            )}
                          </span>
                          <span
                            className={`truncate font-semibold ${videoUi.textPrimary}`}
                            title={video.title}
                          >
                            {video.title}
                          </span>
                        </div>
                      </td>
                      <td className={`px-3 py-3 ${videoUi.textSecondary}`}>
                        {video.channelTitle}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-3 ${videoUi.textMuted}`}
                      >
                        {formatVideoDate(video.publishedAt)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-bold tabular-nums ${videoUi.textPrimary}`}
                      >
                        {formatVideoNumber(video.views)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right tabular-nums ${videoUi.textSecondary}`}
                      >
                        {formatVideoNumber(video.likes)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right tabular-nums ${videoUi.textSecondary}`}
                      >
                        {formatVideoNumber(video.comments)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/workspace/youtube/comments?channel=${encodeURIComponent(video.channelId)}&video=${encodeURIComponent(video.id)}`}
                            className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50 dark:text-[#60A5FA] dark:hover:bg-blue-500/10"
                          >
                            {t("common.goToComments")}
                          </Link>
                          <a
                            href={`https://studio.youtube.com/video/${encodeURIComponent(video.id)}/edit`}
                            target="_blank"
                            rel="noreferrer"
                            title={t("common.openYoutubeStudio")}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-violet-600 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-500/10"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            Studio
                          </a>
                          <a
                            href={`https://www.youtube.com/watch?v=${video.id}`}
                            target="_blank"
                            rel="noreferrer"
                            title={t("common.openYoutube")}
                            className={`rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.08] ${videoUi.textMuted}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </DashboardShell>
  );
}
