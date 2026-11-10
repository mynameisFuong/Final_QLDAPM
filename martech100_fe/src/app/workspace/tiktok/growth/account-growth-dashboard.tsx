"use client";

import Link from "next/link";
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
  CalendarDays,
  Database,
  Eye,
  MessageCircle,
  RefreshCw,
  TrendingUp,
  Video,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { ChevronRightIcon } from "@/app/workspace/components/icons";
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
  storage: {
    currentVideoRows: number;
    previousVideoRows: number;
    firstPublishedAt: string | null;
    lastPublishedAt: string | null;
    lastSyncedAt: string | null;
  };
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
const metricLabels: Record<MetricKey, string> = {
  videos: "Video đăng",
  views: "Lượt xem",
  interactions: "Tương tác",
  comments: "Bình luận",
};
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
      className={`inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${tone}`}
    >
      {signed(value)}
    </span>
  );
}

function SummaryCard({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
}) {
  return (
    <article className="rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#71819A] dark:text-slate-400">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-[-0.04em] text-[#17243D] dark:text-white">
            {value}
          </p>
          <p className="mt-1 text-[11px] text-[#8492A8] dark:text-slate-500">
            {detail}
          </p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
          {icon}
        </span>
      </div>
    </article>
  );
}

export function AccountGrowthDashboard() {
  const [period, setPeriod] = useState(30);
  const [metric, setMetric] = useState<MetricKey>("views");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<GrowthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const today = vietnamDay(new Date());
  const from = addCalendarDays(today, 1 - period);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<GrowthResponse>(
      `tiktok/growth?${new URLSearchParams({ days: String(period), from, to: today })}`,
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
              : "Không tải được dữ liệu tăng trưởng.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [from, period, refreshKey, today]);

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
            `Đang đồng bộ ${job.completed}/${job.total}${job.currentAccount ? ` · ${job.currentAccount}` : ""}`,
          ),
      });
      setNotice(
        payload.failed.length
          ? `Đã đồng bộ; ${payload.failed.length} tài khoản chưa cập nhật được.`
          : "Đã cập nhật chỉ số hiện tại của video trong database.",
      );
      setLoading(true);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Không thể đồng bộ TikTok.",
      );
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
      searchPlaceholder="Tìm tài khoản TikTok..."
      mobileTitle="So sánh tài khoản"
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <nav className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#71819A] dark:text-slate-400">
              <Link
                href="/workspace/tiktok/reports"
                className="hover:text-blue-600"
              >
                Báo cáo TikTok
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span className="text-[#465A78] dark:text-slate-300">
                So sánh tài khoản
              </span>
            </nav>
            <h1 className="text-[28px] font-bold tracking-[-0.04em] text-[#13213A] dark:text-white">
              So sánh hiệu quả theo ngày đăng
            </h1>
            <p className="mt-1.5 max-w-3xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              Mỗi mốc trên biểu đồ là ngày video thực sự được đăng. Nếu một
              account đăng nhiều video trong ngày, hệ thống cộng toàn bộ lượt
              xem, tương tác và bình luận hiện tại của các video trong ngày đó.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <select
                value={period}
                onChange={(event) => {
                  setLoading(true);
                  setPeriod(Number(event.target.value));
                }}
                className="h-10 appearance-none rounded-xl border border-[#DCE4F0] bg-white pl-9 pr-8 text-xs font-semibold text-[#31435F] outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value={7}>7 ngày qua</option>
                <option value={30}>30 ngày qua</option>
                <option value={90}>90 ngày qua</option>
                <option value={365}>365 ngày qua</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => void sync()}
              disabled={syncing}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Đang đồng bộ…" : "Đồng bộ mới"}
            </button>
          </div>
        </header>

        {notice && (
          <p className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">
            {notice}
          </p>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="Video đăng trong kỳ"
            value={loading ? "…" : numberFormat.format(sumCurrent("videos"))}
            detail={`${signed(sumChange("videos"))} so với kỳ liền trước`}
            icon={<Video className="h-5 w-5" />}
          />
          <SummaryCard
            label="Lượt xem của video trong kỳ"
            value={loading ? "…" : compactFormat.format(sumCurrent("views"))}
            detail={`${signed(sumChange("views"))} so với kỳ liền trước`}
            icon={<Eye className="h-5 w-5" />}
          />
          <SummaryCard
            label="Tương tác của video trong kỳ"
            value={
              loading ? "…" : compactFormat.format(sumCurrent("interactions"))
            }
            detail={`${signed(sumChange("interactions"))} so với kỳ liền trước`}
            icon={<TrendingUp className="h-5 w-5" />}
          />
          <SummaryCard
            label="Bình luận của video trong kỳ"
            value={loading ? "…" : numberFormat.format(sumCurrent("comments"))}
            detail={`${signed(sumChange("comments"))} so với kỳ liền trước`}
            icon={<MessageCircle className="h-5 w-5" />}
          />
        </section>

        <section className="mt-3 grid gap-3 lg:grid-cols-[1.35fr_0.65fr]">
          <article className="rounded-2xl border border-[#E5EBF5] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-bold text-[#17243D] dark:text-white">
                  Xu hướng giữa các account
                </h2>
                <p className="mt-1 text-xs text-[#8492A8]">
                  Tổng hợp theo ngày đăng video (giờ Việt Nam), không theo ngày
                  đồng bộ.
                </p>
              </div>
              <div className="flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                {(Object.keys(metricLabels) as MetricKey[]).map((key) => (
                  <button
                    key={key}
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
                  Chưa có video được đăng trong kỳ đã chọn.
                </div>
              )}
            </div>
          </article>

          <article className="rounded-2xl border border-[#E5EBF5] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
            <h2 className="font-bold text-[#17243D] dark:text-white">
              Xếp hạng theo kỳ đã chọn
            </h2>
            <p className="mt-1 text-xs text-[#8492A8]">
              Theo {metricLabels[metric].toLocaleLowerCase("vi")} của các video
              đăng từ {formatDay(data?.range.from ?? from)} đến{" "}
              {formatDay(data?.range.to ?? today)}.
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
                  Chưa có video trong kỳ để xếp hạng.
                </div>
              )}
            </div>
          </article>
        </section>

        <section className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visibleAccounts.map((account, index) => (
            <article
              key={account.openId}
              className="rounded-2xl border border-[#E5EBF5] bg-white p-4 dark:border-slate-800 dark:bg-[#111827]"
            >
              <div className="flex items-center gap-3">
                <span
                  className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: COLORS[index % COLORS.length] }}
                >
                  {account.avatarUrl ? (
                    <Image
                      src={account.avatarUrl}
                      alt=""
                      width={44}
                      height={44}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    account.displayName.slice(0, 1).toUpperCase()
                  )}
                </span>
                <div className="min-w-0">
                  <h3 className="truncate font-bold text-[#17243D] dark:text-white">
                    {account.displayName}
                  </h3>
                  <p className="text-[11px] text-[#8492A8]">
                    {account.activeDays} ngày có đăng video ·{" "}
                    {account.current.videos} video trong kỳ
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                  <p className="text-slate-500">Lượt xem trong kỳ</p>
                  <strong className="mt-1 block text-base text-slate-800 dark:text-white">
                    {numberFormat.format(account.current.views)}
                  </strong>
                  <GrowthPill value={account.change.views} />
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                  <p className="text-slate-500">Tương tác trong kỳ</p>
                  <strong className="mt-1 block text-base text-slate-800 dark:text-white">
                    {numberFormat.format(account.current.interactions)}
                  </strong>
                  <GrowthPill value={account.change.interactions} />
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                  <p className="text-slate-500">Bình luận</p>
                  <strong className="mt-1 block text-base text-slate-800 dark:text-white">
                    {numberFormat.format(account.current.comments)}
                  </strong>
                  <GrowthPill value={account.change.comments} />
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                  <p className="text-slate-500">Video đăng</p>
                  <strong className="mt-1 block text-base text-slate-800 dark:text-white">
                    {numberFormat.format(account.current.videos)}
                  </strong>
                  <GrowthPill value={account.change.videos} />
                </div>
              </div>
              <p className="mt-3 text-[11px] text-[#8492A8]">
                Trung bình{" "}
                {numberFormat.format(Math.round(account.current.avgViews))} lượt
                xem/video · ER{" "}
                {account.current.engagementRate === null
                  ? "—"
                  : `${account.current.engagementRate.toFixed(2)}%`}
              </p>
            </article>
          ))}
        </section>

        <section className="mt-3 overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-2 font-bold text-[#17243D] dark:text-white">
                <Database className="h-4 w-4 text-blue-600" /> Dữ liệu nội dung
                trong database
              </h2>
              <p className="mt-1 text-xs text-[#8492A8]">
                Biểu đồ đọc ngày đăng và chỉ số hiện tại trực tiếp từ từng bản
                ghi video.
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              Nguồn: database
            </span>
          </div>
          <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Video trong kỳ hiện tại</p>
              <strong className="mt-1 block text-xl text-slate-800 dark:text-white">
                {numberFormat.format(data?.storage.currentVideoRows ?? 0)}
              </strong>
              <code className="text-[10px] text-slate-400">
                tiktok_videos.published_at
              </code>
            </div>
            <div>
              <p className="text-xs text-slate-500">
                Video trong kỳ liền trước
              </p>
              <strong className="mt-1 block text-xl text-slate-800 dark:text-white">
                {numberFormat.format(data?.storage.previousVideoRows ?? 0)}
              </strong>
              <code className="text-[10px] text-slate-400">tiktok_videos</code>
            </div>
            <div>
              <p className="text-xs text-slate-500">Video đăng đầu kỳ</p>
              <strong className="mt-1 block text-sm text-slate-800 dark:text-white">
                {data?.storage.firstPublishedAt
                  ? new Date(data.storage.firstPublishedAt).toLocaleString(
                      "vi-VN",
                    )
                  : "Chưa có"}
              </strong>
            </div>
            <div>
              <p className="text-xs text-slate-500">Video đăng cuối kỳ</p>
              <strong className="mt-1 block text-sm text-slate-800 dark:text-white">
                {data?.storage.lastPublishedAt
                  ? new Date(data.storage.lastPublishedAt).toLocaleString(
                      "vi-VN",
                    )
                  : "Chưa có"}
              </strong>
            </div>
          </div>
        </section>
      </main>
    </DashboardShell>
  );
}
