"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useUrlFilterState, choiceFilterCodec, positiveNumberFilterCodec } from "@/lib/use-url-filter-state";
import { ChevronLeft, ChevronRight, Eye, Film, Heart, MessageCircle, Play, RotateCcw, Users } from "lucide-react";
import { EmptyState, formatCompactVi, youtubeCardClass } from "./overview-components";
import { apiFetch, ApiError } from "@/lib/api-client";

type RecentVideo = { id: string; title: string; thumbnail: string | null; publishedAt: string | null; views: string | null; likes: string | null; comments: string | null; channel: { id: string; title: string; handle: string | null } };
type TopChannel = { id: string; title: string; thumbnail: string | null; handle: string | null; videos: string | null; views: string | null; subscribers: string | null };
type RankKey = "videos" | "views" | "subscribers";
const RANK_CODEC = choiceFilterCodec<RankKey>(["videos", "views", "subscribers"]);
type ActivityResponse = { recentVideos?: RecentVideo[]; recentPage?: number; recentHasMore?: boolean; topChannels?: Record<RankKey, TopChannel[]>; rankingPage?: number; topHasMore?: Record<RankKey, boolean>; message?: string };

const compact = (value: string | null) => value === null ? "—" : formatCompactVi(value);

function Thumb({ src, title, round = false }: { src: string | null; title: string; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <span className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-blue-50 via-violet-50 to-slate-100 text-slate-400 dark:from-slate-800 dark:via-slate-800 dark:to-slate-900 ${round ? "h-11 w-11 rounded-full" : "aspect-video w-28 rounded-xl"}`}>{src && !failed ? <Image unoptimized fill sizes={round ? "44px" : "112px"} src={`/api/youtube/image?url=${encodeURIComponent(src)}`} alt={`Ảnh ${title}`} className="object-cover" onError={() => setFailed(true)} /> : <Play className="h-5 w-5" />}</span>;
}

export function RecentActivity({ data, loading, error, page, onPageChange, onRetry }: { data: ActivityResponse | null; loading: boolean; error: string | null; page: number; onPageChange: (page: number) => void; onRetry: () => void }) {
  return <section className={`${youtubeCardClass} p-5 sm:p-6`} aria-label="Hoạt động YouTube gần đây"><h2 className="font-semibold text-yt-ink">Hoạt động gần đây</h2><p className="mt-1 text-xs text-yt-muted">Video mới nhất đã đồng bộ trên toàn hệ thống</p>
    {loading ? <div className="mt-5 space-y-4">{Array.from({ length: 3 }).map((_, index) => <div key={index} className="flex animate-pulse gap-3"><div className="aspect-video w-28 rounded-xl bg-slate-200 dark:bg-slate-700" /><div className="flex-1 space-y-2 pt-1"><div className="h-4 rounded bg-slate-200 dark:bg-slate-700" /><div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800" /></div></div>)}</div> : error ? <div className="mt-5"><EmptyState title="Không tải được hoạt động" description={error} action={<button type="button" onClick={onRetry} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white"><RotateCcw className="h-3.5 w-3.5" />Thử lại</button>} /></div> : data?.recentVideos?.length ? <div className="mt-5 divide-y divide-yt-border">{data.recentVideos.map((video) => <a key={video.id} href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="group flex items-center gap-3 py-3 first:pt-0 last:pb-0"><Thumb src={video.thumbnail} title={video.title} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-yt-ink group-hover:text-blue-700 dark:group-hover:text-blue-300">{video.title}</span><span className="mt-1 block truncate text-xs text-yt-muted">{video.channel.title} · {video.publishedAt ? new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(video.publishedAt)) : "Chưa có ngày đăng"}</span><span className="mt-2 flex flex-wrap gap-2 text-[11px] text-yt-muted"><span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-1 dark:bg-blue-500/10"><Eye className="h-3 w-3" />{compact(video.views)}</span><span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 dark:bg-emerald-500/10"><Heart className="h-3 w-3" />{compact(video.likes)}</span><span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 dark:bg-amber-500/10"><MessageCircle className="h-3 w-3" />{compact(video.comments)}</span></span></span></a>)}</div> : <div className="mt-5"><EmptyState icon={Film} title="Chưa có video đã đồng bộ" description="Video mới sẽ xuất hiện tại đây sau khi đồng bộ kênh." /></div>}
    {data && (page > 1 || data.recentHasMore) && <Pager page={page} hasMore={Boolean(data.recentHasMore)} label="hoạt động" onChange={onPageChange} />}
  </section>;
}

function Pager({ page, hasMore, label, onChange }: { page: number; hasMore: boolean; label: string; onChange: (page: number) => void }) {
  return <div className="mt-4 flex items-center justify-between border-t border-yt-border pt-3 text-xs"><span className="text-yt-muted">Trang {page}</span><div className="flex gap-2"><button type="button" aria-label={`Trang ${label} trước`} disabled={page === 1} onClick={() => onChange(page - 1)} className="rounded-lg border border-yt-border p-2 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><button type="button" aria-label={`Trang ${label} tiếp`} disabled={!hasMore} onClick={() => onChange(page + 1)} className="rounded-lg border border-yt-border p-2 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>;
}

export function TopChannels({ data, loading, tab, page, onTabChange, onPageChange }: { data: ActivityResponse | null; loading: boolean; tab: RankKey; page: number; onTabChange: (tab: RankKey) => void; onPageChange: (page: number) => void }) {
  const meta = { videos: { label: "Video", icon: Film }, views: { label: "Lượt xem", icon: Eye }, subscribers: { label: "Người đăng ký", icon: Users } };
  const channels = data?.topChannels?.[tab] ?? [];
  const max = Math.max(1, ...channels.map((channel) => Number(channel[tab] ?? 0)));
  return <section className={`${youtubeCardClass} p-5 sm:p-6`} aria-label="Top kênh YouTube"><h2 className="font-semibold text-yt-ink">Top kênh YouTube</h2><p className="mt-1 text-xs text-yt-muted">Xếp hạng từ dữ liệu đồng bộ gần nhất</p><div className="mt-4 grid grid-cols-3 rounded-xl border border-yt-border bg-slate-50 p-1 dark:bg-slate-900">{(Object.keys(meta) as RankKey[]).map((key) => <button key={key} type="button" onClick={() => onTabChange(key)} className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${tab === key ? "bg-white text-blue-700 shadow-sm dark:bg-slate-700 dark:text-blue-200" : "text-yt-muted"}`}>{meta[key].label}</button>)}</div>
    {loading ? <div className="mt-4 space-y-3">{Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />)}</div> : channels.length ? <ol className="mt-4 space-y-2">{channels.map((channel, index) => { const Icon = meta[tab].icon; const rank = (page - 1) * 5 + index + 1; const medal = rank === 1 ? "bg-amber-100 text-amber-700" : rank === 2 ? "bg-slate-200 text-slate-700" : rank === 3 ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-600"; return <li key={channel.id} className="rounded-xl p-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"><div className="flex items-center gap-3"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${medal}`}>{rank}</span><Thumb src={channel.thumbnail} title={channel.title} round /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-yt-ink">{channel.title}</span><span className="block truncate text-[11px] text-yt-muted">{channel.handle ?? channel.id}</span></span><span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums text-yt-ink"><Icon className="h-4 w-4 text-blue-600" />{compact(channel[tab])}</span></div><div className="ml-[84px] mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-blue-500" style={{ width: `${Number(channel[tab] ?? 0) / max * 100}%` }} /></div></li>; })}</ol> : <div className="mt-5"><EmptyState icon={Users} title="Chưa có dữ liệu xếp hạng" description="Đồng bộ kênh để tạo bảng xếp hạng." /></div>}
    {data && (page > 1 || data.topHasMore?.[tab]) && <Pager page={page} hasMore={Boolean(data.topHasMore?.[tab])} label="xếp hạng" onChange={onPageChange} />}
  </section>;
}

export function OverviewActivity() {
  const [data, setData] = useState<ActivityResponse | null>(null); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(true);
  const [tab, setTab] = useUrlFilterState<RankKey>("ranking", "videos", RANK_CODEC); const [recentPage, setRecentPage] = useUrlFilterState("recentPage", 1, positiveNumberFilterCodec); const [rankingPage, setRankingPage] = useUrlFilterState("rankingPage", 1, positiveNumberFilterCodec); const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the request status when the URL page changes
    setLoading(true);
    setError(null);
    void apiFetch<ActivityResponse>(`youtube/overview/activity?recentPage=${recentPage}&rankingPage=${rankingPage}`, { signal: controller.signal }).then((body) => { if (!controller.signal.aborted) setData(body); }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof ApiError || cause instanceof Error ? cause.message : "Không tải được hoạt động."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [recentPage, rankingPage, reload]);
  return <div className="mb-6 grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,1fr)]"><RecentActivity data={data} loading={loading} error={error} page={recentPage} onPageChange={setRecentPage} onRetry={() => setReload((value) => value + 1)} /><TopChannels data={data} loading={loading} tab={tab} page={rankingPage} onTabChange={(value) => { setTab(value); setRankingPage(1); }} onPageChange={setRankingPage} /></div>;
}
