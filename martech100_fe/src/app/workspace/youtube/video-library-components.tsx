"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Eye, Film,
  Grid2X2, List, MessageCircle, RefreshCw, Search,
  ThumbsUp, VideoOff, X, ExternalLink, MoreHorizontal, Trash2,
} from "lucide-react";
import { InfoTooltip } from "./overview-components";

export type Video = {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  canDelete?: boolean;
  contentType: "VIDEO" | "SHORTS" | "UNKNOWN";
  thumbnail: string | null;
  publishedAt: string | null;
  duration: string | null;
  views: string | null;
  likes: string | null;
  comments: string | null;
};
export type ChannelOption = { id: string; title: string; handle: string | null };
export type VideoType = "all" | "video" | "shorts" | "unknown";
export type VideoSort = "newest" | "oldest" | "views";

const control = "h-10 rounded-xl border border-yt-border bg-yt-surface text-sm text-yt-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";
const countFormat = new Intl.NumberFormat("vi-VN");
const compactFormat = new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 });

function metric(value: string | null) {
  if (value === null) return "—";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? compactFormat.format(parsed) : "—";
}

function duration(value: string | null) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value ?? "");
  if (!match) return null;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function publishedDate(value: string | null) {
  if (!value) return "Chưa có ngày đăng";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Chưa có ngày đăng" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

export function ChannelMultiSelect({ channel, search, options, loading, open, onOpenChange, onSearchChange, onSelect }: {
  channel: ChannelOption | null;
  search: string;
  options: ChannelOption[];
  loading: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSearchChange: (value: string) => void;
  onSelect: (value: ChannelOption | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) onOpenChange(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, onOpenChange]);

  return <div ref={root} className="relative min-w-0">
    <button type="button" aria-expanded={open} aria-label="Chọn kênh" onClick={() => onOpenChange(!open)} className={`${control} flex w-full items-center gap-2 px-3 text-left hover:border-blue-300`}>
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-100 text-[11px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">{channel?.title.slice(0, 1).toUpperCase() ?? "K"}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{channel?.title ?? "Tất cả kênh"}</span><ChevronDown className="h-4 w-4 shrink-0 text-yt-muted" />
    </button>
    {open && <div className="absolute left-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-3rem))] rounded-2xl border border-yt-border bg-yt-surface p-2 shadow-xl">
      <div className="flex h-9 items-center gap-2 rounded-lg border border-yt-border px-2 focus-within:border-app-primary focus-within:ring-2 focus-within:ring-app-primary/20"><Search className="h-4 w-4 text-yt-muted" /><input value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Tìm kênh..." aria-label="Tìm kênh" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></div>
      <div className="mt-1 max-h-60 overflow-y-auto">
        <button type="button" onClick={() => onSelect(null)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-blue-50 dark:hover:bg-slate-800"><span className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-200">K</span><span className="flex-1">Tất cả kênh</span>{!channel && <Check className="h-4 w-4 text-blue-600" />}</button>
        {loading ? <p className="px-2 py-3 text-xs text-yt-muted">Đang tìm kênh...</p> : options.length ? options.map((option) => <button type="button" key={option.id} onClick={() => onSelect(option)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-blue-50 dark:hover:bg-slate-800"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">{option.title.slice(0, 1).toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{option.title}</span><span className="block truncate text-xs text-yt-muted">{option.handle ?? option.id}</span></span>{channel?.id === option.id && <Check className="h-4 w-4 text-blue-600" />}</button>) : <p className="px-2 py-3 text-xs text-yt-muted">Không tìm thấy kênh.</p>}
      </div>
    </div>}
  </div>;
}

export function VideoFilterBar({ channelPicker, type, sort, query, onTypeChange, onSortChange, onQueryChange }: {
  channelPicker: ReactNode;
  type: VideoType;
  sort: VideoSort;
  query: string;
  onTypeChange: (value: VideoType) => void;
  onSortChange: (value: VideoSort) => void;
  onQueryChange: (value: string) => void;
}) {
  const queryRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement)?.tagName ?? "")) return;
      event.preventDefault(); queryRef.current?.focus();
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const types: Array<{ value: VideoType; label: string }> = [{ value: "all", label: "Tất cả" }, { value: "video", label: "Video" }, { value: "shorts", label: "Shorts" }, { value: "unknown", label: "Chưa xác định" }];
  return <div className="sticky top-[68px] z-30 rounded-2xl border border-yt-border bg-white/95 p-2.5 shadow-yt-card backdrop-blur-xl dark:bg-[#111827]/95" aria-label="Bộ lọc video">
    <div className="grid gap-2 lg:grid-cols-[minmax(170px,1fr)_auto_minmax(150px,0.8fr)_minmax(170px,1fr)] lg:items-center">
      {channelPicker}
      <div className="flex min-w-0 items-center gap-1"><div className="flex h-10 min-w-0 items-center overflow-x-auto rounded-xl border border-yt-border bg-slate-50 p-1 dark:bg-slate-900" aria-label="Loại nội dung">{types.map((item) => <button type="button" key={item.value} onClick={() => onTypeChange(item.value)} aria-pressed={type === item.value} className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${type === item.value ? "bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-200" : "text-yt-muted hover:text-yt-ink"}`}>{item.label}</button>)}</div><InfoTooltip label="Giải thích phân loại Shorts" text="Shorts chỉ được gắn nhãn khi đã xác nhận lúc upload. Video ngắn cũ thiếu tỷ lệ khung hình nằm ở Chưa xác định." /></div>
      <select aria-label="Sắp xếp" value={sort} onChange={(event) => onSortChange(event.target.value as VideoSort)} className={`${control} min-w-0 px-3`}><option value="newest">Mới đăng nhất</option><option value="oldest">Cũ nhất</option><option value="views">Nhiều lượt xem nhất</option></select>
      <label className={`${control} flex min-w-0 items-center gap-2 px-3 focus-within:border-app-primary focus-within:ring-2 focus-within:ring-app-primary/20`}><Search className="h-4 w-4 shrink-0 text-yt-muted" /><input ref={queryRef} type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Tìm tiêu đề video" aria-label="Tìm tiêu đề video" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-yt-muted" /><kbd className="hidden rounded border border-yt-border px-1 text-xs text-yt-muted xl:inline">/</kbd></label>
    </div>
  </div>;
}

export function FilterChips({ channel, type, sort, query, onChannelClear, onTypeClear, onSortClear, onQueryClear, onReset }: {
  channel: ChannelOption | null; type: VideoType; sort: VideoSort; query: string;
  onChannelClear: () => void; onTypeClear: () => void; onSortClear: () => void; onQueryClear: () => void; onReset: () => void;
}) {
  const chips = [
    channel && { label: `Kênh: ${channel.title}`, action: onChannelClear },
    type !== "all" && { label: `Loại: ${{ video: "Video", shorts: "Shorts", unknown: "Chưa xác định" }[type]}`, action: onTypeClear },
    sort !== "newest" && { label: `Sắp xếp: ${sort === "oldest" ? "Cũ nhất" : "Nhiều lượt xem"}`, action: onSortClear },
    query && { label: `Tìm: ${query}`, action: onQueryClear },
  ].filter((chip): chip is { label: string; action: () => void } => Boolean(chip));
  return <div className="flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng">{chips.map((chip) => <button type="button" key={chip.label} onClick={chip.action} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200"><span className="truncate">{chip.label}</span><X className="h-3.5 w-3.5 shrink-0" /></button>)}<button type="button" onClick={onReset} className="text-xs font-semibold text-yt-muted underline-offset-2 hover:text-blue-700 hover:underline">Xóa bộ lọc</button></div>;
}

export function ResultsToolbar({ total, page, loading, layout, trackAction, onLayoutChange, onReload }: {
  total: number; page: number; loading: boolean; layout: "grid" | "list"; trackAction?: ReactNode;
  onLayoutChange: (value: "grid" | "list") => void; onReload: () => void;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-2 py-1"><div><p className="text-sm font-semibold text-yt-ink tabular-nums">{loading ? "Đang tải video..." : `${countFormat.format(total)} video phù hợp`}</p><p className="text-xs text-yt-muted">24 video/trang · Trang {page}</p></div><div className="flex flex-wrap items-center gap-2">{trackAction}<div className="flex rounded-lg border border-yt-border bg-yt-surface p-0.5"><button type="button" aria-label="Xem dạng lưới" aria-pressed={layout === "grid"} onClick={() => onLayoutChange("grid")} className={`rounded-md p-1.5 ${layout === "grid" ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200" : "text-yt-muted"}`}><Grid2X2 className="h-4 w-4" /></button><button type="button" aria-label="Xem dạng danh sách" aria-pressed={layout === "list"} onClick={() => onLayoutChange("list")} className={`rounded-md p-1.5 ${layout === "list" ? "bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200" : "text-yt-muted"}`}><List className="h-4 w-4" /></button></div><button type="button" onClick={onReload} disabled={loading} className={`${control} inline-flex items-center gap-2 px-3 font-semibold hover:border-blue-300 disabled:opacity-50`}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Tải lại</button></div></div>;
}

export function VideoThumbnail({ video }: { video: Video }) {
  const [failed, setFailed] = useState(false);
  const source = video.thumbnail ? `/api/youtube/image?url=${encodeURIComponent(video.thumbnail)}` : null;
  const label = video.contentType === "SHORTS" ? "Shorts" : video.contentType === "VIDEO" ? "Video" : "Chưa xác định";
  return <div className="relative aspect-video shrink-0 overflow-hidden rounded-t-2xl bg-gradient-to-br from-blue-50 via-slate-100 to-violet-100 dark:from-slate-800 dark:to-slate-900">
    {source && !failed ? <>{video.contentType === "SHORTS" && <Image unoptimized src={source} alt="" fill sizes="(min-width: 1536px) 320px, 100vw" className="scale-110 object-cover opacity-50 blur-xl" aria-hidden="true" />}<Image unoptimized src={source} alt={video.title} fill sizes="(min-width: 1536px) 320px, (min-width: 768px) 440px, 100vw" className={`${video.contentType === "SHORTS" ? "object-contain" : "object-cover"} transition-transform duration-200 group-hover:scale-[1.02]`} onError={() => setFailed(true)} /></> : <div className="absolute inset-0 grid place-items-center"><Film className="h-10 w-10 text-blue-300 dark:text-[#B8C7DC]" aria-label="Chưa có ảnh video" /></div>}
    <span className={`absolute left-2 top-2 rounded-md px-2 py-1 text-[11px] font-bold shadow-sm ${video.contentType === "SHORTS" ? "bg-red-50 text-red-700" : video.contentType === "VIDEO" ? "bg-blue-50 text-blue-700" : "bg-white/90 text-slate-700"}`}>{label}</span>
    {duration(video.duration) && <span className="absolute bottom-2 right-2 rounded-md bg-slate-950/80 px-2 py-0.5 text-xs font-semibold text-white tabular-nums">{duration(video.duration)}</span>}
  </div>;
}

export function VideoCard({ video, layout, onDelete }: { video: Video; layout: "grid" | "list"; onDelete?: (video: Video) => void }) {
  const [copied, setCopied] = useState(false);
  const url = `https://www.youtube.com/watch?v=${video.id}`;
  const open = () => window.open(url, "_blank", "noopener,noreferrer");
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { setCopied(false); }
  };
  return <article className={`group relative overflow-hidden rounded-2xl border border-yt-border bg-yt-surface shadow-yt-card transition-[transform,box-shadow,border-color] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-yt-hover focus-within:ring-2 focus-within:ring-blue-500 dark:hover:border-blue-500/40 ${layout === "list" ? "sm:flex" : ""}`}>
    {video.canDelete && onDelete && <details className="absolute right-2 top-2 z-30 text-sm" onKeyDown={(event) => { if (event.key === 'Escape') event.currentTarget.open = false; }}><summary aria-label={`Tùy chọn video ${video.title}`} className="flex h-8 w-8 list-none items-center justify-center rounded-lg bg-slate-950/80 text-white shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 [&::-webkit-details-marker]:hidden"><MoreHorizontal className="h-5 w-5" /></summary><div className="absolute right-0 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"><button type="button" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); onDelete(video); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-500 dark:text-red-400 dark:hover:bg-red-500/10"><Trash2 className="h-4 w-4" />Xóa khỏi YouTube</button></div></details>}
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Mở video ${video.title} trên YouTube`} className="absolute inset-0 z-10 focus-visible:outline-none" />
    <div className={`relative ${layout === "list" ? "sm:w-60 sm:shrink-0 [&>div]:sm:rounded-l-2xl [&>div]:sm:rounded-tr-none" : ""}`}><VideoThumbnail video={video} /><div className="absolute bottom-2 left-2 z-20 flex gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"><button type="button" onClick={open} aria-label={`Xem ${video.title} trên YouTube`} className="rounded-lg bg-slate-950/85 p-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"><ExternalLink className="h-4 w-4" /></button><button type="button" onClick={() => { void copy(); }} aria-label={copied ? "Đã sao chép link" : `Sao chép link ${video.title}`} className="rounded-lg bg-slate-950/85 p-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</button></div></div>
    <div className="flex min-w-0 flex-1 flex-col p-3.5"><h3 className="line-clamp-2 min-h-10 text-[15px] font-semibold leading-5 text-yt-ink group-hover:text-blue-700 dark:group-hover:text-blue-300">{video.title}</h3><div className="mt-2 flex min-w-0 items-center gap-2 text-xs text-yt-muted"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-100 text-[10px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">{video.channelTitle.slice(0, 1).toUpperCase()}</span><span className="truncate">{video.channelTitle}</span><span aria-hidden="true">·</span><time className="shrink-0">{publishedDate(video.publishedAt)}</time></div><div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-yt-border pt-2.5 text-xs text-yt-muted tabular-nums"><span className="inline-flex items-center gap-1" title="Lượt xem"><Eye className="h-3.5 w-3.5" />{metric(video.views)}</span><span className="inline-flex items-center gap-1" title="Lượt thích"><ThumbsUp className="h-3.5 w-3.5" />{metric(video.likes)}</span><span className="inline-flex items-center gap-1" title="Bình luận"><MessageCircle className="h-3.5 w-3.5" />{metric(video.comments)}</span></div></div>
  </article>;
}

export function VideoGrid({ videos, layout, onDelete }: { videos: Video[]; layout: "grid" | "list"; onDelete?: (video: Video) => void }) {
  return <div className={layout === "grid" ? "grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" : "space-y-3"}>{videos.map((video) => <VideoCard key={video.id} video={video} layout={layout} onDelete={onDelete} />)}</div>;
}

export function VideoCardSkeleton() {
  return <div className="overflow-hidden rounded-2xl border border-yt-border bg-yt-surface" aria-hidden="true"><div className="aspect-video animate-pulse bg-slate-100 dark:bg-slate-800" /><div className="space-y-3 p-4"><div className="h-4 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" /><div className="h-4 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" /><div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" /></div></div>;
}

export function EmptyState({ kind, message, onAction }: { kind: "empty" | "error"; message?: string; onAction: () => void }) {
  return <div role={kind === "error" ? "alert" : "status"} className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-yt-border bg-yt-surface px-5 py-8 text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10"><VideoOff className="h-6 w-6" /></span><h2 className="mt-3 text-base font-semibold text-yt-ink">{kind === "error" ? "Không tải được thư viện video" : "Không có video phù hợp"}</h2><p className="mt-1 max-w-md text-sm text-yt-muted">{message ?? "Hãy đổi bộ lọc hoặc đồng bộ thêm video."}</p><button type="button" onClick={onAction} className="mt-4 rounded-xl border border-yt-border bg-yt-surface px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">{kind === "error" ? "Thử lại" : "Xóa bộ lọc"}</button></div>;
}

export function Pagination({ page, total, hasMore, onPageChange }: { page: number; total: number; hasMore: boolean; onPageChange: (page: number) => void }) {
  const pageCount = Math.max(1, Math.ceil(total / 24));
  const start = Math.max(1, Math.min(page - 1, pageCount - 2));
  const pages = Array.from({ length: Math.min(3, pageCount) }, (_, index) => start + index);
  return <nav aria-label="Phân trang video" className="flex flex-wrap items-center justify-between gap-3 pt-2"><span className="text-xs text-yt-muted tabular-nums">Trang {page} / {pageCount}</span><div className="flex items-center gap-1.5"><button type="button" disabled={page === 1} onClick={() => onPageChange(page - 1)} className={`${control} inline-flex items-center gap-1 px-3 font-semibold disabled:cursor-not-allowed disabled:opacity-40`}><ChevronLeft className="h-4 w-4" />Trước</button>{pages.map((item) => <button type="button" key={item} aria-label={`Trang ${item}`} aria-current={page === item ? "page" : undefined} onClick={() => onPageChange(item)} className={`${control} min-w-10 px-2 font-semibold tabular-nums ${page === item ? "border-blue-300 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200" : ""}`}>{item}</button>)}<button type="button" disabled={!hasMore} onClick={() => onPageChange(page + 1)} className={`${control} inline-flex items-center gap-1 px-3 font-semibold disabled:cursor-not-allowed disabled:opacity-40`}>Tiếp<ChevronRight className="h-4 w-4" /></button></div></nav>;
}
