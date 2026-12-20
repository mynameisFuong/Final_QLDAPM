"use client";

import { useUrlFilterState, positiveNumberFilterCodec } from "@/lib/use-url-filter-state";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clipboard,
  ExternalLink,
  Film,
  Info,
  MessageCircle,
  RefreshCw,
  Search,
  SquarePlay,
  Upload,
} from "lucide-react";
import type { YouTubeChannel } from "./youtube-types";

export const youtubeCardClass =
  "rounded-yt-card border border-yt-border bg-yt-surface shadow-yt-card transition-[transform,box-shadow,border-color] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-yt-hover dark:hover:border-blue-500/35";

export function formatCompactVi(value: string | number) {
  return new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(value));
}

export function InfoTooltip({ text, label = "Xem giải thích" }: { text: string; label?: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-yt-muted transition hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-8 z-50 hidden w-72 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-left text-xs font-normal leading-5 text-slate-100 shadow-xl group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

export function EmptyState({
  icon: Icon = CircleHelp,
  title,
  description,
  action,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center rounded-yt-card border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        <Icon className="h-5 w-5" />
      </span>
      <h3 className="mt-4 text-sm font-semibold text-yt-ink">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-5 text-yt-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ChannelAvatar({ channel, size = "md" }: { channel: Pick<YouTubeChannel, "title" | "thumbnail">; size?: "sm" | "md" | "lg" }) {
  const [failed, setFailed] = useState(false);
  const dimensions = size === "lg" ? "h-16 w-16" : size === "sm" ? "h-10 w-10" : "h-11 w-11";
  const pixels = size === "lg" ? 64 : size === "sm" ? 40 : 44;
  return (
    <span className={`relative flex ${dimensions} shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-gradient-to-br from-red-50 to-slate-100 text-red-600 dark:border-slate-700 dark:from-red-500/15 dark:to-slate-800`}>
      {channel.thumbnail && !failed ? (
        <Image
          unoptimized
          src={`/api/youtube/image?url=${encodeURIComponent(channel.thumbnail)}`}
          alt={`Ảnh đại diện kênh ${channel.title}`}
          width={pixels}
          height={pixels}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <SquarePlay className={size === "lg" ? "h-7 w-7" : "h-5 w-5"} aria-hidden="true" />
      )}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  canUpload,
  busy,
  onUpload,
  onRefresh,
  syncFirst = false,
  compact = false,
}: {
  title: string;
  description: string;
  canUpload: boolean;
  busy: boolean;
  onUpload: () => void;
  onRefresh: () => void;
  syncFirst?: boolean;
  compact?: boolean;
}) {
  return (
    <header className={`${compact ? "mb-6 items-start" : "mb-5 items-end"} flex flex-wrap justify-between gap-4`}>
      <div>
        <nav aria-label="Breadcrumb" className="mb-2 text-xs font-medium text-yt-muted">
          <Link href="/" className="hover:text-blue-700">Martech100</Link>
          <span aria-hidden="true" className="mx-1.5">/</span>YouTube
        </nav>
        <h1 className="text-[28px] font-semibold tracking-[-0.035em] text-yt-ink sm:text-[32px]">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-yt-muted">{description}</p>
      </div>
      <div className={`flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end ${compact ? "sm:mt-6" : ""}`}>
        {canUpload && (
          <button type="button" onClick={onUpload} className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-yt-control bg-red-600 px-5 text-sm font-semibold text-white shadow-sm transition duration-200 hover:bg-red-700 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-200 active:scale-[0.98] sm:flex-none ${syncFirst ? "order-2" : ""}`}>
            <Upload className="h-4 w-4" /> Upload video
          </button>
        )}
        <button type="button" onClick={onRefresh} disabled={busy} className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-yt-control border border-yt-border bg-yt-surface px-5 text-sm font-semibold text-yt-ink shadow-sm transition duration-200 hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100 active:scale-[0.98] disabled:opacity-55 dark:hover:bg-blue-500/10 sm:flex-none ${syncFirst ? "order-1" : ""}`}>
          <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
          {busy ? "Đang đồng bộ..." : "Đồng bộ từ YouTube"}
        </button>
      </div>
    </header>
  );
}

export function FilterBar({
  channels,
  selected,
  loading,
  days,
  syncing,
  canExport,
  onSelect,
  onDaysChange,
  onSync,
  onExport,
}: {
  channels: YouTubeChannel[];
  selected: YouTubeChannel | null;
  loading: boolean;
  days: 7 | 28 | 90 | "all";
  syncing: boolean;
  canExport: boolean;
  onSelect: (id: string) => void;
  onDaysChange: (days: 7 | 28 | 90 | "all") => void;
  onSync: () => void;
  onExport: () => void;
}) {
  const periods: Array<{ value: 7 | 28 | 90 | "all"; label: string }> = [
    { value: 7, label: "7 ngày" },
    { value: 28, label: "28 ngày" },
    { value: 90, label: "90 ngày" },
    { value: "all", label: "Tất cả" },
  ];
  return (
    <section className="sticky top-[70px] z-30 mb-5 rounded-yt-card border border-yt-border bg-white/95 p-3 shadow-yt-card backdrop-blur-xl dark:bg-[#111827]/95" aria-label="Bộ lọc tổng quan YouTube">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <label className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-yt-border bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
          {selected ? <ChannelAvatar channel={selected} size="sm" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600"><SquarePlay className="h-5 w-5" /></span>}
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-yt-muted">Kênh đang phân tích</span>
            <select value={selected?.id ?? ""} onChange={(event) => onSelect(event.target.value)} disabled={loading || channels.length === 0} className="mt-0.5 w-full cursor-pointer appearance-none bg-transparent text-sm font-semibold text-yt-ink outline-none disabled:opacity-50">
              <option value="" disabled>{loading ? "Đang tải kênh..." : "Chọn kênh"}</option>
              {channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.title}{channel.managementStatus === "CONNECTED" ? " · Đã kết nối" : " · Theo dõi"}</option>)}
            </select>
          </span>
          {selected?.managementStatus === "CONNECTED" && <span className="hidden rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300 sm:inline">Đã kết nối</span>}
        </label>

        <div className="grid grid-cols-4 rounded-xl border border-yt-border bg-slate-50 p-1 dark:bg-slate-900/60" aria-label="Khoảng thời gian Analytics">
          {periods.map((period) => <button key={String(period.value)} type="button" aria-pressed={days === period.value} onClick={() => onDaysChange(period.value)} className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${days === period.value ? "bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-200" : "text-yt-muted hover:text-yt-ink"}`}>{period.label}</button>)}
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={onSync} disabled={!selected || selected.managementStatus !== "CONNECTED" || syncing} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-yt-border bg-yt-surface px-4 text-sm font-semibold text-yt-ink transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-45 dark:hover:bg-blue-500/10 xl:flex-none">
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />{syncing ? "Đang đồng bộ..." : "Đồng bộ chỉ số"}
          </button>
          <button type="button" onClick={onExport} disabled={!canExport} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-45 xl:flex-none">
            <ExternalLink className="h-4 w-4" />Xuất báo cáo
          </button>
        </div>
      </div>
    </section>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = "blue",
  loading = false,
  change,
  help,
}: {
  label: string;
  value: string | number | null | undefined;
  icon: ComponentType<{ className?: string }>;
  tone?: "blue" | "violet" | "red" | "amber" | "emerald" | "cyan";
  loading?: boolean;
  change?: number | null;
  help?: string;
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
    violet: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
    red: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
    emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    cyan: "bg-cyan-50 text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300",
  };
  return (
    <article className={`${youtubeCardClass} p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="h-5 w-5" /></span>
        {help && <InfoTooltip text={help} />}
      </div>
      <p className="mt-4 text-[13px] font-medium text-yt-muted">{label}</p>
      {loading ? <div className="mt-2 h-9 w-24 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-700" /> : <div className="mt-1 flex items-end gap-2"><strong className="text-[30px] font-semibold leading-none tracking-[-0.035em] text-yt-ink tabular-nums">{value === null || value === undefined ? "—" : typeof value === "number" ? formatCompactVi(value) : value}</strong>{typeof change === "number" && <span className={`mb-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${change >= 0 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"}`}>{change >= 0 ? "+" : ""}{change}%</span>}</div>}
    </article>
  );
}

export function ChannelDonut({ channels }: { channels: YouTubeChannel[] }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [page, setPage] = useUrlFilterState("channelPage", 1, positiveNumberFilterCodec);
  const colors = ["#2563EB", "#7C3AED", "#F59E0B", "#14B8A6", "#EC4899", "#EF4444"];
  const items = channels.map((channel, index) => ({ ...channel, count: channel.storedVideoCount ?? 0, color: colors[index % colors.length] }));
  const total = items.reduce((sum, item) => sum + item.count, 0);
  let cursor = 0;
  const segments = items.filter((item) => item.count > 0).map((item) => { const start = cursor; cursor += item.count / total * 100; return `${item.color} ${start}% ${cursor}%`; });
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visible = items.slice((safePage - 1) * pageSize, safePage * pageSize);
  return (
    <div className="mt-5 grid items-center gap-6 md:grid-cols-[190px_minmax(0,1fr)]">
      <div className="relative mx-auto h-44 w-44 transition-transform duration-200" role="img" aria-label={`Phân bổ ${total} video đã lưu theo ${channels.length} kênh`} style={{ transform: hovered ? "scale(1.025)" : undefined }}>
        <div className="absolute inset-0 rounded-full shadow-inner" style={{ background: total ? `conic-gradient(${segments.join(", ")})` : "#E2E8F0" }} />
        <div className="absolute inset-[27%] flex flex-col items-center justify-center rounded-full bg-yt-surface shadow-[0_0_0_1px_var(--yt-border)]"><strong className="text-2xl font-semibold tabular-nums">{formatCompactVi(total)}</strong><span className="mt-1 text-[11px] text-yt-muted">video đã lưu</span></div>
      </div>
      <div>
        <div className="space-y-2.5">{visible.map((item) => <div key={item.id} onMouseEnter={() => setHovered(item.id)} onMouseLeave={() => setHovered(null)} className={`grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition ${item.count === 0 ? "opacity-45" : hovered === item.id ? "bg-slate-50 dark:bg-slate-800" : ""}`}><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.count ? item.color : "#CBD5E1" }} /><span className="truncate font-medium">{item.title}</span><strong className="tabular-nums">{formatCompactVi(item.count)}</strong><span className="w-10 text-right text-xs text-yt-muted">{total && item.count ? Math.round(item.count / total * 100) : 0}%</span></div>)}</div>
        {pageCount > 1 && <div className="mt-4 flex items-center justify-between border-t border-yt-border pt-3 text-xs"><span className="text-yt-muted">Trang {safePage}/{pageCount}</span><div className="flex gap-2"><button type="button" aria-label="Trang chú giải trước" disabled={safePage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-lg border border-yt-border p-1.5 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button type="button" aria-label="Trang chú giải tiếp" disabled={safePage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="rounded-lg border border-yt-border p-1.5 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>}
      </div>
    </div>
  );
}

export function QuickActions() {
  const actions = [
    { href: "/workspace/youtube/videos", label: "Xem thư viện video", detail: "Duyệt video đã đồng bộ", icon: Film, tone: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" },
    { href: "/workspace/youtube/upload", label: "Upload video", detail: "Đăng lên kênh đã kết nối", icon: Upload, tone: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" },
    { href: "/workspace/youtube/comments", label: "Bình luận", detail: "Quản lý thảo luận", icon: MessageCircle, tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  ];
  return <div className="mt-5 space-y-3">{actions.map(({ href, label, detail, icon: Icon, tone }) => <Link key={href} href={href} className="group flex items-center gap-3 rounded-xl border border-yt-border p-3 transition duration-200 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"><span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-yt-ink">{label}</span><span className="block text-xs text-yt-muted">{detail}</span></span><ChevronRight className="h-4 w-4 text-yt-muted transition group-hover:translate-x-0.5 group-hover:text-blue-600" /></Link>)}</div>;
}

export function ChannelList({
  channels,
  selectedId,
  query,
  loading,
  page,
  total,
  hasMore,
  onQueryChange,
  onSelect,
  onPageChange,
  compact = false,
}: {
  channels: YouTubeChannel[];
  selectedId: string | null;
  query: string;
  loading: boolean;
  page: number;
  total: number;
  hasMore: boolean;
  onQueryChange: (value: string) => void;
  onSelect: (id: string) => void;
  onPageChange: (page: number) => void;
  compact?: boolean;
}) {
  const visible = useMemo(() => channels.filter((channel) => `${channel.title} ${channel.customUrl ?? ""} ${channel.id}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi").trim())), [channels, query]);
  return (
    <section className={`${youtubeCardClass} overflow-hidden ${compact ? "h-fit lg:sticky lg:top-24" : ""}`} aria-label="Danh sách kênh">
      <div className="border-b border-yt-border p-4 sm:p-5"><div className="flex items-center justify-between"><h2 className="font-semibold text-yt-ink">Danh sách kênh</h2><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-yt-muted dark:bg-slate-800">{visible.length}</span></div><label className="relative mt-3 block"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Tìm tên kênh hoặc Channel ID" aria-label="Tìm kênh" className="h-10 w-full rounded-xl border border-yt-border bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:bg-slate-900" /></label></div>
      {loading ? <div className="space-y-3 p-4">{Array.from({ length: 3 }).map((_, index) => <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />)}</div> : visible.length ? <div>{visible.map((channel) => <button key={channel.id} type="button" onClick={() => onSelect(channel.id)} aria-current={selectedId === channel.id ? "true" : undefined} className={`relative flex w-full items-center gap-3 border-b border-yt-border px-4 py-3.5 text-left transition last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${selectedId === channel.id ? "bg-[#EFF6FF] before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full before:bg-blue-600 dark:bg-blue-500/10" : ""}`}><ChannelAvatar channel={channel} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-yt-ink">{channel.title}</span><span className={`block truncate text-xs text-yt-muted ${compact ? "max-sm:hidden" : ""}`}>{channel.customUrl ?? channel.id}</span><span className={`mt-1 inline-flex text-[11px] font-semibold ${channel.managementStatus === "CONNECTED" ? "text-emerald-700 dark:text-emerald-300" : "text-yt-muted"}`}>{channel.managementStatus === "CONNECTED" ? "Đã kết nối" : "Chỉ theo dõi"} · {channel.storedVideoCount ?? "—"} video</span></span><ChevronRight className="h-4 w-4 text-yt-muted" /></button>)}</div> : <div className="p-4"><EmptyState title="Không tìm thấy kênh" description={channels.length ? "Thử thay đổi từ khóa tìm kiếm." : "Chưa có kênh YouTube để hiển thị."} /></div>}
      {(!compact || page > 1 || hasMore) && <div className="flex items-center justify-between border-t border-yt-border px-4 py-3 text-xs text-[#64748B] dark:text-slate-400"><span>Trang {page} · {total} kênh</span><div className="flex gap-2"><button type="button" disabled={page === 1 || loading} onClick={() => onPageChange(page - 1)} className="rounded-lg border border-yt-border px-2.5 py-1.5 font-semibold disabled:opacity-40">Trước</button><button type="button" disabled={!hasMore || loading} onClick={() => onPageChange(page + 1)} className="rounded-lg border border-yt-border px-2.5 py-1.5 font-semibold disabled:opacity-40">Tiếp</button></div></div>}
    </section>
  );
}

export function ChannelDetail({ channel, syncing, onSync, children, compact = false }: { channel: YouTubeChannel | null; syncing: boolean; onSync: () => void; children?: ReactNode; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!channel) return <section id="chi-tiet-kenh" className={`${youtubeCardClass} min-w-0 p-5`}><EmptyState title="Chọn một kênh để xem tổng quan" description="Chi tiết, chỉ số và video của kênh sẽ xuất hiện tại đây." /></section>;
  const copyId = async () => { await navigator.clipboard.writeText(channel.id); setCopied(true); window.setTimeout(() => setCopied(false), 1600); };
  return (
    <section id="chi-tiet-kenh" className={`${youtubeCardClass} min-w-0 overflow-hidden`} aria-label="Chi tiết kênh">
      <div className={`border-b border-yt-border ${compact ? "p-4 sm:p-5" : "p-5 sm:p-6"}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4"><ChannelAvatar channel={channel} size="lg" /><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-xl font-semibold text-yt-ink">{channel.title}</h2><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${channel.managementStatus === "CONNECTED" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>{channel.managementStatus === "CONNECTED" ? "Đã kết nối" : "Chỉ theo dõi"}</span></div><div className={`flex min-w-0 flex-wrap items-center text-yt-muted ${compact ? "mt-1 gap-x-3 gap-y-1" : ""}`}><p className={`${compact ? "text-xs" : "mt-1 w-full text-sm"}`}>{channel.customUrl ?? "Chưa có handle công khai"}</p><div className={`${compact ? "" : "mt-2"} flex min-w-0 items-center gap-1.5 text-xs`}><span className="truncate">ID: {channel.id}</span><button type="button" onClick={() => void copyId()} aria-label="Sao chép Channel ID" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 hover:text-blue-700 dark:hover:bg-slate-800">{copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Clipboard className="h-3.5 w-3.5" />}</button></div></div></div></div>
          <div className="flex flex-wrap gap-2"><a href={`https://www.youtube.com/channel/${channel.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-yt-border px-3 py-2 text-xs font-semibold text-yt-ink transition hover:border-blue-300 hover:bg-blue-50 dark:hover:bg-blue-500/10">Mở kênh <ExternalLink className="h-3.5 w-3.5" /></a><button type="button" onClick={onSync} disabled={syncing} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />{syncing ? "Đang cập nhật..." : channel.backfillComplete ? "Cập nhật video mới" : "Đồng bộ 50 video tiếp theo"}</button></div>
        </div>
        <p className={`line-clamp-3 whitespace-pre-line text-sm leading-6 text-[#64748B] dark:text-slate-400 ${compact ? "my-3 italic" : "mt-4"}`}>{channel.description || "Kênh chưa có mô tả công khai."}</p>
      </div>
      {children}
    </section>
  );
}
