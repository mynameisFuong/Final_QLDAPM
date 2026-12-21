"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Eye,
  Film,
  Heart,
  MessageCircle,
  RefreshCw,
  SquarePlay,
  TrendingUp,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch, ApiError } from "@/lib/api-client";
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
  formatVideoNumber,
  todayIsoDate,
  videoUi,
  type VideoPeriodValue,
} from "@/app/workspace/video-shared";

type MetricKey = "videos" | "views" | "interactions" | "comments";
const PERIOD_CODEC = choiceFilterCodec<VideoPeriodValue>([
  "7",
  "30",
  "90",
  "custom",
]);
const METRIC_CODEC = choiceFilterCodec<MetricKey>([
  "videos",
  "views",
  "interactions",
  "comments",
]);

type MetricValues = Record<MetricKey, number> & {
  likes: number;
  shares: number;
  avgViews: number;
  engagementRate: number | null;
};

type GrowthChannel = {
  channelId: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  managementStatus: "CONNECTED" | "PUBLIC_ONLY";
  subscribers: string | null;
  lastSyncedAt: string | null;
  activeDays: number;
  current: MetricValues;
  previous: MetricValues;
  change: Record<MetricKey, number>;
  timeline: Array<MetricValues & { date: string }>;
};

type GrowthResponse = {
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
  accounts: GrowthChannel[];
};

const SERIES_COLORS = [
  "#2563EB",
  "#8B5CF6",
  "#F59E0B",
  "#10B981",
  "#EC4899",
  "#06B6D4",
];

function DeltaPill({ value }: { value: number }) {
  const tone =
    value > 0
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
      : value < 0
        ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
        : "bg-slate-100 text-slate-600 dark:bg-white/[0.08] dark:text-slate-300";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${tone}`}
    >
      {value > 0 ? "+" : ""}
      {formatVideoCompact(value)}
    </span>
  );
}

export function YouTubeGrowthDashboard() {
  const t = useTranslations("workspaceYoutube");
  const today = todayIsoDate();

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

  const [data, setData] = useState<GrowthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(
    () => computePeriodRange(period, customFrom, customTo)!,
    [period, customFrom, customTo],
  );

  const loadGrowth = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const result = await apiFetch<GrowthResponse>(
          `youtube/growth?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
          { signal },
        );
        if (!signal?.aborted) setData(result);
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : "Không tải được dữ liệu so sánh kênh YouTube.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range.from, range.to],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch growth comparison from API on range change
    void loadGrowth(controller.signal);
    return () => controller.abort();
  }, [loadGrowth]);

  const handleSyncAll = async () => {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    try {
      await apiFetch("youtube/sync", { method: "POST" });
      await loadGrowth();
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể đồng bộ kênh YouTube.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const filteredChannels = useMemo(() => {
    const accounts = data?.accounts ?? [];
    const q = search.trim().toLocaleLowerCase("vi");
    if (!q) return accounts;
    return accounts.filter(
      (ch) =>
        ch.displayName.toLocaleLowerCase("vi").includes(q) ||
        (ch.handle ?? "").toLocaleLowerCase("vi").includes(q),
    );
  }, [data?.accounts, search]);

  const totals = useMemo(() => {
    return filteredChannels.reduce(
      (acc, ch) => {
        acc.videos += ch.current.videos;
        acc.views += ch.current.views;
        acc.interactions += ch.current.interactions;
        acc.comments += ch.current.comments;
        acc.videosDelta += ch.change.videos;
        acc.viewsDelta += ch.change.views;
        acc.interactionsDelta += ch.change.interactions;
        acc.commentsDelta += ch.change.comments;
        return acc;
      },
      {
        videos: 0,
        views: 0,
        interactions: 0,
        comments: 0,
        videosDelta: 0,
        viewsDelta: 0,
        interactionsDelta: 0,
        commentsDelta: 0,
      },
    );
  }, [filteredChannels]);

  const chartChannels = useMemo(
    () => filteredChannels.slice(0, SERIES_COLORS.length),
    [filteredChannels],
  );

  const lineData = useMemo(() => {
    const dates = new Set<string>();
    for (const ch of chartChannels) {
      for (const pt of ch.timeline) dates.add(pt.date);
    }
    return Array.from(dates)
      .sort()
      .map((day) => {
        const entry: Record<string, string | number> = { date: day };
        for (const ch of chartChannels) {
          const found = ch.timeline.find((pt) => pt.date === day);
          entry[ch.channelId] = found ? found[metric] : 0;
        }
        return entry;
      });
  }, [chartChannels, metric]);

  const barData = useMemo(
    () =>
      chartChannels.map((ch) => ({
        name:
          ch.displayName.length > 18
            ? `${ch.displayName.slice(0, 17)}…`
            : ch.displayName,
        current: ch.current[metric],
        previous: ch.previous[metric],
      })),
    [chartChannels, metric],
  );

  const metricTabs: Array<{ key: MetricKey; label: string }> = [
    { key: "views", label: t("growth.metrics.views") },
    { key: "videos", label: t("growth.metrics.videos") },
    { key: "interactions", label: t("growth.metrics.interactions") },
    { key: "comments", label: t("growth.metrics.comments") },
  ];

  const signedNote = (v: number) =>
    `${v > 0 ? "+" : ""}${formatVideoCompact(v)} vs kỳ trước`;

  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-growth"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("growth.searchPlaceholder")}
      mobileTitle={t("growth.title")}
    >
      <main className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.growth") },
          ]}
          title={t("growth.title")}
          description={
            data
              ? t("growth.compareNote", {
                  from: formatVideoDate(data.range.from),
                  to: formatVideoDate(data.range.to),
                  prevFrom: formatVideoDate(data.previousRange.from),
                  prevTo: formatVideoDate(data.previousRange.to),
                })
              : t("growth.description")
          }
          actions={
            <button
              type="button"
              onClick={() => void handleSyncAll()}
              disabled={syncing}
              className={`${videoUi.secondaryButton} ${videoUi.focusRing}`}
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? t("common.syncing") : t("common.syncAll")}
            </button>
          }
        />

        <section
          aria-label="Bộ lọc tăng trưởng YouTube"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-app-border bg-app-surface p-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
        >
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

        <VideoStatGrid
          loading={loading}
          items={[
            {
              label: t("growth.metrics.views"),
              value: totals.views,
              note: signedNote(totals.viewsDelta),
              icon: Eye,
              tone: "blue",
            },
            {
              label: t("growth.metrics.videos"),
              value: totals.videos,
              note: signedNote(totals.videosDelta),
              icon: Film,
              tone: "violet",
            },
            {
              label: t("growth.metrics.interactions"),
              value: totals.interactions,
              note: signedNote(totals.interactionsDelta),
              icon: Heart,
              tone: "emerald",
            },
            {
              label: t("growth.metrics.comments"),
              value: totals.comments,
              note: signedNote(totals.commentsDelta),
              icon: MessageCircle,
              tone: "amber",
            },
          ]}
        />

        {/* Metric switcher + charts */}
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
          <section className={`${videoUi.card} min-w-0 p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
                  {t("growth.chartTitle")}
                </h2>
                <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                  Top {chartChannels.length} kênh theo ngày đăng video
                </p>
              </div>
              <div
                className={`inline-flex flex-wrap rounded-xl p-0.5 ${videoUi.inset}`}
              >
                {metricTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={metric === tab.key}
                    onClick={() => setMetric(tab.key)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      metric === tab.key
                        ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
                        : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="mt-5 h-72 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
            ) : lineData.length > 0 ? (
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={lineData}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="rgba(148,163,184,0.18)"
                      strokeDasharray="4 6"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) =>
                        v.slice(5).split("-").reverse().join("/")
                      }
                      tick={{ fontSize: 11, fill: "#7D8DA6" }}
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
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {chartChannels.map((ch, idx) => (
                      <Line
                        key={ch.channelId}
                        type="monotone"
                        dataKey={ch.channelId}
                        name={ch.displayName}
                        stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                        strokeWidth={2.2}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-5 flex h-72 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#DCE4F0] text-center dark:border-[rgba(120,160,220,0.2)]">
                <TrendingUp className={`h-8 w-8 ${videoUi.textMuted}`} />
                <p className={`text-xs ${videoUi.textMuted}`}>
                  Chưa có video đăng trong khoảng thời gian đã chọn.
                </p>
              </div>
            )}
          </section>

          <section className={`${videoUi.card} min-w-0 p-5`}>
            <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
              Kỳ này vs Kỳ trước
            </h2>
            <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
              Tổng theo từng kênh
            </p>
            {loading ? (
              <div className="mt-5 h-72 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
            ) : barData.length > 0 ? (
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={barData}
                    margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="rgba(148,163,184,0.18)"
                      strokeDasharray="4 6"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: "#7D8DA6" }}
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
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="previous"
                      name="Kỳ trước"
                      fill="#94A3B8"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="current"
                      name="Kỳ này"
                      fill="#2563EB"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="mt-5 flex h-72 items-center justify-center text-xs text-slate-400">
                {t("growth.empty")}
              </div>
            )}
          </section>
        </div>

        {/* Channel Ranking Table */}
        <section className={`${videoUi.card} overflow-hidden`}>
          <div className={`border-b px-5 py-4 ${videoUi.divider}`}>
            <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
              {t("growth.tableTitle")}
            </h2>
          </div>

          {loading ? (
            <div className="space-y-3 p-5">
              {[1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]"
                />
              ))}
            </div>
          ) : filteredChannels.length === 0 ? (
            <p className={`px-5 py-10 text-center text-sm ${videoUi.textMuted}`}>
              {t("growth.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead
                  className={`border-b text-[11px] uppercase tracking-wide ${videoUi.divider} ${videoUi.textMuted}`}
                >
                  <tr>
                    <th className="px-5 py-3 font-semibold">Kênh</th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Video đăng
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Lượt xem
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      TB view/video
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Tương tác
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Bình luận
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">ER%</th>
                    <th className="px-5 py-3 text-right font-semibold">
                      Chi tiết
                    </th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${videoUi.divider}`}>
                  {filteredChannels.map((ch) => (
                    <tr
                      key={ch.channelId}
                      className="transition hover:bg-[#F7FAFE] dark:hover:bg-white/[0.025]"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          {ch.avatarUrl ? (
                            <Image
                              unoptimized
                              src={`/api/youtube/image?url=${encodeURIComponent(ch.avatarUrl)}`}
                              alt=""
                              width={36}
                              height={36}
                              className="h-9 w-9 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                              <SquarePlay className="h-4 w-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p
                              className={`truncate font-semibold ${videoUi.textPrimary}`}
                            >
                              {ch.displayName}
                            </p>
                            <p className={`truncate text-[11px] ${videoUi.textMuted}`}>
                              {ch.handle ?? ch.channelId}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className={`font-bold tabular-nums ${videoUi.textPrimary}`}>
                            {formatVideoNumber(ch.current.videos)}
                          </span>
                          <DeltaPill value={ch.change.videos} />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className={`font-bold tabular-nums ${videoUi.textPrimary}`}>
                            {formatVideoNumber(ch.current.views)}
                          </span>
                          <DeltaPill value={ch.change.views} />
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right tabular-nums ${videoUi.textSecondary}`}
                      >
                        {formatVideoNumber(ch.current.avgViews)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className={`font-bold tabular-nums ${videoUi.textPrimary}`}>
                            {formatVideoNumber(ch.current.interactions)}
                          </span>
                          <DeltaPill value={ch.change.interactions} />
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right tabular-nums ${videoUi.textSecondary}`}
                      >
                        {formatVideoNumber(ch.current.comments)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold tabular-nums ${videoUi.textSecondary}`}
                      >
                        {ch.current.engagementRate === null
                          ? "—"
                          : `${ch.current.engagementRate}%`}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={`/workspace/youtube/videos?channel=${encodeURIComponent(ch.channelId)}`}
                          className="font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                        >
                          {t("accounts.viewVideos")} →
                        </Link>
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
