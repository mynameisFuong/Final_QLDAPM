"use client";
import { useAuth } from "@/context/AuthContext";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  useUrlFilterState,
  textFilterCodec,
} from "@/lib/use-url-filter-state";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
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
  MessageCircle,
  RefreshCw,
  TrendingUp,
  Video,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  TikTokPageHeader,
  TikTokPeriodFilter,
  VideoStatGrid,
  videoButton,
  videoUi,
  type VideoPeriod,
} from "../workspace-ui";
import {
  metricCodec,
  omitDefaultCodec,
  periodRangeCodec,
  validRange,
} from "../workspace-filters";
import { addCalendarDays, vietnamDay } from "../reports/report-date-range";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import { apiFetch, ApiError } from "@/lib/api-client";

type MetricKey = "videos" | "views" | "interactions" | "comments";
type MetricValues = Record<MetricKey, number> & {
  likes: number;
  shares: number;
  avgViews: number;
  engagementRate: number | null;
};
type ChangeValues = Record<MetricKey, number> & {
  likes: number;
  shares: number;
};
type TimelinePoint = MetricValues & {
  date: string;
};
type GrowthAccount = {
  openId: string;
  displayName: string;
  avatarUrl: string | null;
  lastSyncedAt: string | null;
  activeDays: number;
  current: MetricValues;
  previous: MetricValues;
  change: ChangeValues;
  timeline: TimelinePoint[];
};
type GrowthResponse = {
  source: "database";
  basis: "video_published_at";
  range: { from: string; to: string };
  previousRange: { from: string; to: string };
  accounts: GrowthAccount[];
};

const COLORS = [
  "#2563EB",
  "#8B5CF6",
  "#F59E0B",
  "#14B8A6",
  "#EC4899",
  "#64748B",
];
const numberFormat = new Intl.NumberFormat("vi-VN");
const compactFormat = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function formatDay(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year.slice(-2)}`;
}

function signed(value: number) {
  return `${value > 0 ? "+" : ""}${numberFormat.format(value)}`;
}

function GrowthPill({ value }: { value: number }) {
  const tone =
    value > 0
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
      : value < 0
        ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${tone}`}
    >
      {signed(value)}
    </span>
  );
}

export function AccountGrowthDashboard() {
  const isAdmin = useAuth().user?.role === "admin";
  const t = useTranslations("workspaceTiktok.unified");
  const g = useTranslations("workspaceTiktok.growth");
  const defaultPeriodRange = useMemo(() => {
    const defaultTo = vietnamDay(new Date());
    return {
      period: "30" as VideoPeriod,
      from: addCalendarDays(defaultTo, -29),
      to: defaultTo,
    };
  }, []);
  const growthPeriodCodec = useMemo(() => periodRangeCodec("30"), []);
  const [periodRange, setPeriodRange] = useUrlFilterState(
    "period",
    defaultPeriodRange,
    growthPeriodCodec,
  );
  const { period, from: customFrom, to: customTo } = periodRange;
  const growthMetricCodec = useMemo(
    () => omitDefaultCodec(metricCodec, "views"),
    [],
  );
  const [metric, setMetric] = useUrlFilterState(
    "metric",
    "views",
    growthMetricCodec,
  );
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [data, setData] = useState<GrowthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const today = vietnamDay(new Date());
  const from =
    period === "custom"
      ? customFrom
      : addCalendarDays(today, 1 - Number(period));
  const to = period === "custom" ? customTo : today;
  const rangeValid = validRange(from, to);

  const metricLabels: Record<MetricKey, string> = useMemo(
    () => ({
      videos: g("colVideos"),
      views: g("colViews"),
      interactions: g("colInteractions"),
      comments: g("colComments"),
    }),
    [g],
  );

  useEffect(() => {
    const controller = new AbortController();
    if (!rangeValid) return () => controller.abort();
    apiFetch<GrowthResponse>(
      `tiktok/growth?${new URLSearchParams({ from, to })}`,
      { signal: controller.signal },
    )
      .then((payload) => {
        setData(payload);
        setNotice(null);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setNotice(
            error instanceof ApiError || error instanceof Error
              ? error.message
              : g("loadError"),
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [from, to, rangeValid, refreshKey, g]);

  const visibleAccounts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("vi");
    return (data?.accounts ?? []).filter(
      (account) =>
        !query || account.displayName.toLocaleLowerCase("vi").includes(query),
    );
  }, [data?.accounts, search]);

  const chartData = useMemo(() => {
    const dates = [
      ...new Set(
        visibleAccounts.flatMap((account) =>
          account.timeline.map((point) => point.date),
        ),
      ),
    ].sort();
    return dates.map((date) => {
      const row: Record<string, string | number | null> = { date };
      for (const account of visibleAccounts) {
        row[account.openId] =
          account.timeline.find((point) => point.date === date)?.[metric] ??
          null;
      }
      return row;
    });
  }, [metric, visibleAccounts]);

  const ranking = useMemo(
    () =>
      [...visibleAccounts].sort(
        (a, b) => b.current[metric] - a.current[metric],
      ),
    [metric, visibleAccounts],
  );
  const rankingData = useMemo(
    () =>
      ranking.map((account) => ({
        name: account.displayName,
        value: account.current[metric],
      })),
    [metric, ranking],
  );
  const sumCurrent = (key: MetricKey) =>
    visibleAccounts.reduce((sum, account) => sum + account.current[key], 0);
  const sumChange = (key: MetricKey) =>
    visibleAccounts.reduce((sum, account) => sum + account.change[key], 0);

  async function sync() {
    setSyncing(true);
    setNotice(null);
    try {
      const payload = await syncAllTikTok({
        onProgress: (job) =>
          setNotice(
            t("syncProgress", {
              progress: `${job.completed}/${job.total}${job.currentAccount ? ` · ${job.currentAccount}` : ""}`,
            }),
          ),
      });
      setNotice(
        payload.failed.length
          ? g("syncPartial", { count: payload.failed.length })
          : g("syncDone"),
      );
      setLoading(true);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : g("syncError"));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-growth"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={g("searchPlaceholder")}
      mobileTitle={g("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <TikTokPageHeader
          page="growth"
          actions={
            isAdmin && (
              <button
                type="button"
                className={videoButton}
                disabled={syncing}
                onClick={() => void sync()}
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                {t(syncing ? "syncing" : "sync")}
              </button>
            )
          }
        />
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-app-border bg-app-surface p-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <TikTokPeriodFilter
            period={period}
            from={customFrom}
            to={customTo}
            onPeriod={(value) => {
              setLoading(true);
              setPeriodRange((prev) => ({ ...prev, period: value }));
            }}
            onFrom={(value) => {
              setLoading(true);
              setPeriodRange((prev) => ({ ...prev, from: value }));
            }}
            onTo={(value) => {
              setLoading(true);
              setPeriodRange((prev) => ({ ...prev, to: value }));
            }}
          />
        </div>
        {!rangeValid && (
          <p role="alert" className="mb-4 text-rose-600">
            {t("invalidRange")}
          </p>
        )}

        {notice && (
          <p className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">
            {notice}
          </p>
        )}

        <VideoStatGrid
          loading={loading}
          items={[
            {
              label: g("summaryVideos"),
              value: sumCurrent("videos"),
              displayValue: numberFormat.format(sumCurrent("videos")),
              note: g("vsPrevious", { delta: signed(sumChange("videos")) }),
              icon: Video,
              tone: "violet",
            },
            {
              label: g("summaryViews"),
              value: sumCurrent("views"),
              displayValue: numberFormat.format(sumCurrent("views")),
              note: g("vsPrevious", { delta: signed(sumChange("views")) }),
              icon: Eye,
              tone: "blue",
            },
            {
              label: g("summaryInteractions"),
              value: sumCurrent("interactions"),
              displayValue: numberFormat.format(sumCurrent("interactions")),
              note: g("vsPrevious", {
                delta: signed(sumChange("interactions")),
              }),
              icon: TrendingUp,
              tone: "emerald",
            },
            {
              label: g("summaryComments"),
              value: sumCurrent("comments"),
              displayValue: numberFormat.format(sumCurrent("comments")),
              note: g("vsPrevious", { delta: signed(sumChange("comments")) }),
              icon: MessageCircle,
              tone: "amber",
            },
          ]}
        />

        <section className="mt-4 grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
          <article className={`${videoUi.card} p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className={`font-bold ${videoUi.textPrimary}`}>
                  {g("trendTitle")}
                </h2>
                <p className={`mt-1 text-xs ${videoUi.textMuted}`}>
                  {g("trendDescription")}
                </p>
              </div>
              <div className="flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {(Object.keys(metricLabels) as MetricKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMetric(key)}
                    className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${metric === key ? "bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-blue-300" : "text-slate-500"}`}
                  >
                    {metricLabels[key]}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 h-[330px]">
              {loading ? (
                <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              ) : chartData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 14, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="#E7ECF4"
                      strokeDasharray="3 4"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDay}
                      tick={{ fill: "#8492A8", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={72}
                      tickFormatter={(value) =>
                        compactFormat.format(Number(value))
                      }
                      tick={{ fill: "#8492A8", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      labelFormatter={(value) => formatDay(String(value))}
                      formatter={(value) =>
                        numberFormat.format(Number(value ?? 0))
                      }
                    />
                    <Legend />
                    {visibleAccounts.map((account, index) => (
                      <Line
                        key={account.openId}
                        type="monotone"
                        connectNulls
                        dataKey={account.openId}
                        name={account.displayName}
                        stroke={COLORS[index % COLORS.length]}
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-700">
                  {g("emptyTrend")}
                </div>
              )}
            </div>
          </article>

          <article className={`${videoUi.card} p-5`}>
            <h2 className={`font-bold ${videoUi.textPrimary}`}>
              {g("rankingChartTitle")}
            </h2>
            <p className={`mt-1 text-xs ${videoUi.textMuted}`}>
              {g("rankingChartSubtitle", {
                metric: metricLabels[metric].toLocaleLowerCase("vi"),
                from: formatDay(data?.range.from ?? from),
                to: formatDay(data?.range.to ?? to),
              })}
            </p>
            <div className="mt-4 h-[330px]">
              {rankingData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={rankingData}
                    layout="vertical"
                    margin={{ left: 4, right: 16 }}
                  >
                    <CartesianGrid
                      stroke="#E7ECF4"
                      strokeDasharray="3 4"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tickFormatter={(value) =>
                        compactFormat.format(Number(value))
                      }
                      tick={{ fill: "#8492A8", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      dataKey="name"
                      type="category"
                      width={112}
                      tick={{ fill: "#65748D", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value) =>
                        numberFormat.format(Number(value ?? 0))
                      }
                    />
                    <Bar
                      dataKey="value"
                      name={metricLabels[metric]}
                      fill="#2563EB"
                      radius={[0, 6, 6, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-center text-sm text-slate-500">
                  {g("emptyRanking")}
                </div>
              )}
            </div>
          </article>
        </section>

        <section className={`${videoUi.card} mt-3 overflow-hidden`}>
          <div className={`border-b px-5 py-4 ${videoUi.divider}`}>
            <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
              {g("tableTitle")}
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
          ) : ranking.length === 0 ? (
            <p className={`px-5 py-10 text-center text-sm ${videoUi.textMuted}`}>
              {g("emptyRanking")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead
                  className={`border-b text-[11px] uppercase tracking-wide ${videoUi.divider} ${videoUi.textMuted}`}
                >
                  <tr>
                    <th className="px-4 py-3 font-semibold">{g("colRank")}</th>
                    <th className="px-4 py-3 font-semibold">{g("colChannel")}</th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colVideos")}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colViews")}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colAvgViews")}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colInteractions")}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colComments")}
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      {g("colEr")}
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      {g("colActions")}
                    </th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${videoUi.divider}`}>
                  {ranking.map((account, index) => (
                    <tr
                      key={account.openId}
                      className="transition hover:bg-[#F7FAFE] dark:hover:bg-white/[0.025]"
                    >
                      <td
                        className={`px-4 py-3 font-bold tabular-nums ${videoUi.textMuted}`}
                      >
                        #{index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white"
                            style={{
                              backgroundColor: COLORS[index % COLORS.length],
                            }}
                          >
                            {account.avatarUrl ? (
                              <Image
                                src={account.avatarUrl}
                                alt=""
                                width={36}
                                height={36}
                                unoptimized
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              account.displayName.slice(0, 1).toUpperCase()
                            )}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`truncate font-semibold ${videoUi.textPrimary}`}
                            >
                              {account.displayName}
                            </p>
                            <p className={`truncate text-[11px] ${videoUi.textMuted}`}>
                              {g("activeDaysMeta", {
                                days: account.activeDays,
                                videos: account.current.videos,
                              })}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            className={`font-bold tabular-nums ${videoUi.textPrimary}`}
                          >
                            {numberFormat.format(account.current.videos)}
                          </span>
                          <GrowthPill value={account.change.videos} />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            className={`font-bold tabular-nums ${videoUi.textPrimary}`}
                          >
                            {numberFormat.format(account.current.views)}
                          </span>
                          <GrowthPill value={account.change.views} />
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right tabular-nums ${videoUi.textSecondary}`}
                      >
                        {numberFormat.format(
                          Math.round(account.current.avgViews),
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            className={`font-bold tabular-nums ${videoUi.textPrimary}`}
                          >
                            {numberFormat.format(account.current.interactions)}
                          </span>
                          <GrowthPill value={account.change.interactions} />
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span
                            className={`font-bold tabular-nums ${videoUi.textPrimary}`}
                          >
                            {numberFormat.format(account.current.comments)}
                          </span>
                          <GrowthPill value={account.change.comments} />
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold tabular-nums ${videoUi.textSecondary}`}
                      >
                        {account.current.engagementRate === null
                          ? "—"
                          : `${account.current.engagementRate.toFixed(2)}%`}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/workspace/tiktok/videos?channel=${encodeURIComponent(account.openId)}`}
                          className="font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                        >
                          {t("viewVideos")} →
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
