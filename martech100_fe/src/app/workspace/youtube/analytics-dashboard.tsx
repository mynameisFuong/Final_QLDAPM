"use client";

import { useMemo, useState, type ComponentType } from "react";
import { useUrlFilterState, choiceFilterCodec } from "@/lib/use-url-filter-state";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Eye, Heart, Info, MessageCircle, Share2, ThumbsDown, Users, X } from "lucide-react";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";
import { EmptyState, InfoTooltip, StatCard, formatCompactVi, youtubeCardClass } from "./overview-components";

export type AnalyticsRow = { day: string; views: number } & Partial<Record<"estimatedMinutesWatched" | "averageViewDuration" | "subscribersGained" | "subscribersLost" | "likes" | "dislikes" | "comments" | "shares", number>>;
export type AnalyticsResponse = {
  status: "ready" | "needs_connection" | "needs_reconnect" | "api_not_enabled_or_denied" | "unavailable";
  days: number | "all";
  startDate?: string | null; endDate?: string; lastAvailableDay?: string | null;
  metricsLastAvailableDay?: string | null; lastSyncedAt?: string | null;
  rows?: AnalyticsRow[];
  totals?: { views: number } & Partial<Record<"estimatedMinutesWatched" | "subscribersGained" | "subscribersLost" | "likes" | "dislikes" | "comments" | "shares", number>>;
  message?: string;
};
type MetricKey = "views" | "watchTime" | "subscribers";
const YOUTUBE_METRIC_CODEC = choiceFilterCodec<MetricKey>(["views", "watchTime", "subscribers"]);

export function downloadAnalyticsReport(analytics: AnalyticsResponse, channel: string | undefined, channelId: string) {
  const rows = analytics.rows ?? [];
  const totals = analytics.totals;
  const metric = (value: number | undefined) => value ?? "";
  downloadWorkbook(`bao-cao-youtube-${channelId}-${timestampForFilename()}`, [
    { name: "Tổng quan", rows: [
      { "Chỉ số": "Kênh", "Giá trị": channel ?? channelId }, { "Chỉ số": "Channel ID", "Giá trị": channelId },
      { "Chỉ số": "Từ ngày", "Giá trị": analytics.startDate ?? "" }, { "Chỉ số": "Đến ngày yêu cầu", "Giá trị": analytics.endDate ?? "" },
      { "Chỉ số": "Lượt xem có dữ liệu đến", "Giá trị": analytics.lastAvailableDay ?? "" }, { "Chỉ số": "Chỉ số khác có dữ liệu đến", "Giá trị": analytics.metricsLastAvailableDay ?? "" },
      { "Chỉ số": "Đồng bộ gần nhất", "Giá trị": analytics.lastSyncedAt ?? "" }, { "Chỉ số": "Lượt xem trong kỳ", "Giá trị": metric(totals?.views) },
      { "Chỉ số": "Giờ xem trong kỳ", "Giá trị": totals?.estimatedMinutesWatched === undefined ? "" : totals.estimatedMinutesWatched / 60 },
      { "Chỉ số": "Lượt thích", "Giá trị": metric(totals?.likes) }, { "Chỉ số": "Không thích", "Giá trị": metric(totals?.dislikes) },
      { "Chỉ số": "Bình luận", "Giá trị": metric(totals?.comments) }, { "Chỉ số": "Chia sẻ", "Giá trị": metric(totals?.shares) },
      { "Chỉ số": "Đăng ký tăng ròng", "Giá trị": totals?.subscribersGained === undefined || totals.subscribersLost === undefined ? "" : totals.subscribersGained - totals.subscribersLost },
    ] },
    { name: "Theo ngày", rows: rows.map((row) => ({
      "Ngày": row.day, "Lượt xem": row.views,
      "Giờ xem": row.estimatedMinutesWatched === undefined ? "" : row.estimatedMinutesWatched / 60,
      "Thời lượng xem TB (giây)": metric(row.averageViewDuration), "Lượt thích": metric(row.likes),
      "Không thích": metric(row.dislikes), "Bình luận": metric(row.comments), "Chia sẻ": metric(row.shares),
      "Đăng ký tăng": metric(row.subscribersGained), "Đăng ký giảm": metric(row.subscribersLost),
      "Đăng ký tăng ròng": row.subscribersGained === undefined || row.subscribersLost === undefined ? "" : row.subscribersGained - row.subscribersLost,
    })) },
  ]);
}

function metricValue(row: AnalyticsRow, metric: MetricKey) {
  if (metric === "views") return row.views;
  if (metric === "watchTime") return row.estimatedMinutesWatched === undefined ? null : Math.round(row.estimatedMinutesWatched / 6) / 10;
  return row.subscribersGained === undefined || row.subscribersLost === undefined ? null : row.subscribersGained - row.subscribersLost;
}

export function TrendChart({ rows, loading, message, onSync }: { rows: AnalyticsRow[]; loading: boolean; message: string; onSync: () => void }) {
  const [metric, setMetric] = useUrlFilterState<MetricKey>("metric", "views", YOUTUBE_METRIC_CODEC);
  const options: Array<{ key: MetricKey; label: string; color: string }> = [
    { key: "views", label: "Lượt xem", color: "#2563EB" }, { key: "watchTime", label: "Giờ xem", color: "#7C3AED" }, { key: "subscribers", label: "Đăng ký", color: "#059669" },
  ];
  const selected = options.find((option) => option.key === metric) ?? options[0];
  const data = useMemo(() => rows.map((row) => ({ day: row.day, value: metricValue(row, metric) })), [metric, rows]);
  const hasData = data.some((row) => row.value !== null && row.value !== 0);
  return <section className={`${youtubeCardClass} min-w-0 p-5 sm:p-6`} aria-label="Biểu đồ xu hướng Analytics">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-yt-ink">Xu hướng hiệu quả</h3><p className="mt-1 text-xs text-yt-muted">Số liệu theo từng ngày trong kỳ đã chọn</p></div><div className="flex rounded-xl border border-yt-border bg-slate-50 p-1 dark:bg-slate-900">{options.map((option) => <button key={option.key} type="button" aria-pressed={metric === option.key} onClick={() => setMetric(option.key)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${metric === option.key ? "bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-200" : "text-yt-muted hover:text-yt-ink"}`}>{option.label}</button>)}</div></div>
    {loading ? <div className="mt-6 h-72 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" /> : hasData ? <div className="mt-6 h-72 w-full" role="img" aria-label={`Biểu đồ ${selected.label.toLocaleLowerCase("vi")} theo ngày`}><ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 10, right: 12, left: -18, bottom: 2 }}><defs><linearGradient id={`metric-${metric}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={selected.color} stopOpacity={0.24} /><stop offset="100%" stopColor={selected.color} stopOpacity={0.015} /></linearGradient></defs><CartesianGrid stroke="var(--yt-chart-grid)" strokeDasharray="4 6" vertical={false} /><XAxis dataKey="day" tickFormatter={(value: string) => value.slice(5).split("-").reverse().join("/")} tick={{ fontSize: 11, fill: "var(--yt-muted)" }} minTickGap={20} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 11, fill: "var(--yt-muted)" }} axisLine={false} tickLine={false} tickFormatter={(value) => formatCompactVi(Number(value))} /><Tooltip cursor={{ stroke: selected.color, strokeDasharray: "4 4", strokeOpacity: 0.3 }} contentStyle={{ borderRadius: 12, border: "1px solid var(--yt-border)", boxShadow: "0 12px 30px rgba(15,23,42,.12)", background: "var(--yt-surface)" }} formatter={(value) => [formatCompactVi(Number(value ?? 0)), selected.label]} labelFormatter={(value) => `Ngày ${String(value).split("-").reverse().join("/")}`} /><Area type="monotone" dataKey="value" stroke={selected.color} strokeWidth={2.5} fill={`url(#metric-${metric})`} connectNulls={false} activeDot={{ r: 5 }} /></AreaChart></ResponsiveContainer></div> : <div className="mt-6"><EmptyState icon={BarChart3} title="Chưa có dữ liệu trong khoảng này" description={message} action={<button type="button" onClick={onSync} className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">Đồng bộ chỉ số</button>} /></div>}
  </section>;
}

export function EngagementCard({ totals }: { totals: AnalyticsResponse["totals"] | undefined }) {
  const items: Array<{ label: string; value: number | undefined; icon: ComponentType<{ className?: string }>; color: string; track: string }> = [
    { label: "Lượt thích", value: totals?.likes, icon: Heart, color: "bg-emerald-500", track: "bg-emerald-100 dark:bg-emerald-500/15" },
    { label: "Không thích", value: totals?.dislikes, icon: ThumbsDown, color: "bg-rose-500", track: "bg-rose-100 dark:bg-rose-500/15" },
    { label: "Bình luận", value: totals?.comments, icon: MessageCircle, color: "bg-amber-500", track: "bg-amber-100 dark:bg-amber-500/15" },
    { label: "Chia sẻ", value: totals?.shares, icon: Share2, color: "bg-cyan-500", track: "bg-cyan-100 dark:bg-cyan-500/15" },
  ];
  const max = Math.max(1, ...items.map((item) => item.value ?? 0));
  return <section className={`${youtubeCardClass} min-w-0 p-5 sm:p-6`} aria-label="Tương tác trong kỳ"><div className="flex items-start justify-between"><div><h3 className="font-semibold text-yt-ink">Tương tác trong kỳ</h3><p className="mt-1 text-xs text-yt-muted">So sánh tương đối theo từng loại</p></div><InfoTooltip text="Dislike chỉ xuất hiện khi Analytics của kênh đã cấp quyền trả về chỉ số này." /></div><div className="mt-7 space-y-6">{items.map(({ label, value, icon: Icon, color, track }) => <div key={label}><div className="mb-2 flex items-center justify-between text-sm"><span className="flex items-center gap-2 font-medium text-yt-muted"><Icon className="h-4 w-4" />{label}</span><strong className="font-semibold tabular-nums text-yt-ink">{value === undefined ? "—" : formatCompactVi(value)}</strong></div><div className={`h-2 overflow-hidden rounded-full ${track}`}><div className={`h-full rounded-full transition-[width] duration-500 ${color}`} style={{ width: value ? `${Math.max(5, value / max * 100)}%` : "0%" }} /></div></div>)}</div></section>;
}

export function AnalyticsDashboard({ analytics, loading, error, channel, days, onConnect, onSync }: { analytics: AnalyticsResponse | null; loading: boolean; error: string | null; channel: string | undefined; days: 7 | 28 | 90 | "all"; onConnect: () => void; onSync: () => void; syncing: boolean }) {
  const [warningOpen, setWarningOpen] = useState(true);
  const ready = analytics?.status === "ready";
  const rows = ready ? (analytics.rows ?? []) : [];
  const totals = ready && rows.length ? analytics.totals : undefined;
  const noValues = ready && (!totals || Object.values(totals).every((item) => item === undefined || item === 0));
  const value = (input: number | undefined) => noValues ? null : input;
  const message = error ?? (analytics?.status === "needs_reconnect" ? "Quyền kết nối YouTube đã hết hạn hoặc bị thu hồi. Hãy kết nối lại." : analytics?.status === "api_not_enabled_or_denied" ? "Hãy bật YouTube Analytics API trong Google Cloud và kiểm tra quyền kênh." : analytics?.status === "needs_connection" ? "Kết nối tài khoản quản trị kênh để xem số liệu theo ngày." : analytics?.status === "unavailable" ? "YouTube Analytics chưa phản hồi. Hãy thử lại sau." : "Chọn kênh đã kết nối và đồng bộ để xem số liệu theo ngày.");
  const lag = Boolean(ready && analytics?.endDate && analytics.lastAvailableDay && analytics.lastAvailableDay < analytics.endDate);
  const metrics = [
    { label: "Lượt xem", value: value(totals?.views), icon: Eye, tone: "blue" as const },
    { label: "Giờ xem", value: value(totals?.estimatedMinutesWatched === undefined ? undefined : Math.round(totals.estimatedMinutesWatched / 6) / 10), icon: BarChart3, tone: "violet" as const },
    { label: "Lượt thích", value: value(totals?.likes), icon: Heart, tone: "emerald" as const },
    { label: "Không thích", value: value(totals?.dislikes), icon: ThumbsDown, tone: "red" as const },
    { label: "Bình luận", value: value(totals?.comments), icon: MessageCircle, tone: "amber" as const },
    { label: "Lượt chia sẻ", value: value(totals?.shares), icon: Share2, tone: "cyan" as const },
    { label: "Đăng ký tăng ròng", value: value(totals?.subscribersGained === undefined || totals.subscribersLost === undefined ? undefined : totals.subscribersGained - totals.subscribersLost), icon: Users, tone: "blue" as const },
  ];
  return <section className="mb-6 space-y-5" aria-label="Hiệu quả kênh YouTube">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><div className="flex items-center gap-1"><h2 className="text-lg font-semibold text-yt-ink">Hiệu quả kênh · {channel ?? "chưa chọn kênh"}</h2><InfoTooltip text="Đây là số phát sinh trong kỳ của kênh đang chọn, khác với KPI toàn hệ thống phía trên." /></div><p className="mt-1 text-sm text-yt-muted">YouTube Analytics · {days === "all" ? "Từ trước đến nay" : `${days} ngày gần đây`}</p></div>{analytics?.lastSyncedAt && <span className="text-xs text-yt-muted">Đồng bộ {new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(analytics.lastSyncedAt))}</span>}</div>
    {(lag || (ready && analytics?.metricsLastAvailableDay !== analytics?.lastAvailableDay)) && warningOpen && <div role="status" className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"><Info className="h-4 w-4 shrink-0 text-amber-600" /><span className="min-w-0 flex-1">Dữ liệu YouTube có thể trễ so với ngày hiện tại.</span><InfoTooltip label="Tìm hiểu thêm về độ trễ dữ liệu" text={`Lượt xem có dữ liệu đến ${analytics?.lastAvailableDay ?? "chưa xác định"}; các chỉ số khác đến ${analytics?.metricsLastAvailableDay ?? "chưa xác định"}. YouTube thường cần thêm thời gian xử lý ngày mới nhất.`} /><button type="button" onClick={() => setWarningOpen(false)} aria-label="Đóng cảnh báo" className="rounded-lg p-1 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:hover:bg-amber-500/20"><X className="h-4 w-4" /></button></div>}
    {!ready && !loading && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-100"><span>{message}</span>{(analytics?.status === "needs_reconnect" || analytics?.status === "needs_connection") && <button type="button" onClick={onConnect} className="font-semibold text-blue-700 hover:underline dark:text-blue-300">Đến trang Kết nối</button>}</div>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">{metrics.map((item) => <StatCard key={item.label} {...item} loading={loading} help="Số phát sinh trong khoảng thời gian đang chọn. Dấu — nghĩa là chưa có dữ liệu khả dụng." />)}</div>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.75fr)]"><TrendChart rows={rows} loading={loading} message={message} onSync={onSync} /><EngagementCard totals={totals} /></div>
  </section>;
}
