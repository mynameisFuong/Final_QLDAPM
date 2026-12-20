"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ConfirmDialog } from '@/app/settings/confirm-dialog';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useUrlFilterState, choiceFilterCodec, jsonFilterCodec, positiveNumberFilterCodec, textFilterCodec } from '@/lib/use-url-filter-state';
import {
  ChannelMultiSelect,
  EmptyState,
  FilterChips,
  Pagination,
  ResultsToolbar,
  VideoCardSkeleton,
  VideoFilterBar,
  VideoGrid,
  type ChannelOption,
  type Video,
  type VideoType,
  type VideoSort,
} from "./video-library-components";

type VideosResponse = { videos?: Video[]; total?: number; hasMore?: boolean; message?: string; error?: string };
const videoChannelCodec = jsonFilterCodec<ChannelOption | null>();
const videoTypeCodec = choiceFilterCodec<VideoType>(["all", "video", "shorts", "unknown"]);
const videoSortCodec = choiceFilterCodec<VideoSort>(["newest", "oldest", "views"]);

async function readJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  try {
    return await apiFetch<T>(url, { signal });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }
}

export function VideoLibrary({ trackAction }: { trackAction?: ReactNode }) {
  const [channel, setChannel] = useUrlFilterState("channel", null, videoChannelCodec);
  const [channelSearch, setChannelSearch] = useUrlFilterState("channelQ", "", textFilterCodec);
  const [channelOptions, setChannelOptions] = useState<ChannelOption[]>([]);
  const [channelOptionsLoading, setChannelOptionsLoading] = useState(false);
  const [channelPickerOpen, setChannelPickerOpen] = useState(false);
  const [type, setType] = useUrlFilterState("type", "all", videoTypeCodec);
  const [sort, setSort] = useUrlFilterState("sort", "newest", videoSortCodec);
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useUrlFilterState("page", 1, positiveNumberFilterCodec);
  const [reload, setReload] = useState(0);
  const [videos, setVideos] = useState<Video[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [deleteTarget, setDeleteTarget] = useState<Video | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const deleteVideo = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true); setDeleteError(null); setNotice(null);
    try {
      await apiFetch(`youtube/channels/${encodeURIComponent(deleteTarget.channelId)}/videos/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' });
      setNotice(`Đã xóa video “${deleteTarget.title}” khỏi YouTube.`);
      setDeleteTarget(null);
      if (videos.length === 1 && page > 1) setPage((value) => value - 1);
      setReload((value) => value + 1);
    } catch (cause) { setDeleteTarget(null); setDeleteError(cause instanceof ApiError || cause instanceof Error ? cause.message : 'Chưa xác nhận được kết quả xóa. Hãy kiểm tra YouTube Studio.'); }
    finally { setDeleting(false); }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setChannelOptionsLoading(true);
      void readJson<{ channels: ChannelOption[]; message?: string; error?: string }>(
        `youtube/channels/options?q=${encodeURIComponent(channelSearch)}`,
        controller.signal,
      ).then((data) => {
        if (!controller.signal.aborted) setChannelOptions(data.channels ?? []);
      }).catch(() => {
        if (!controller.signal.aborted) setChannelOptions([]);
      }).finally(() => {
        if (!controller.signal.aborted) setChannelOptionsLoading(false);
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [channelSearch]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), type, sort });
    if (channel) params.set("channelId", channel.id);
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filters synchronize with the existing backend query
    setLoading(true);
    setError(null);
    void readJson<VideosResponse>(`youtube/videos?${params.toString()}`, controller.signal).then((data) => {
      if (!controller.signal.aborted) {
        setVideos(data.videos ?? []);
        setTotal(data.total ?? 0);
        setHasMore(Boolean(data.hasMore));
      }
    }).catch((cause) => {
      if (!controller.signal.aborted) {
        setError(cause instanceof ApiError || cause instanceof Error ? cause.message : "Không tải được video.");
        setVideos([]);
        setTotal(0);
        setHasMore(false);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [channel, type, sort, debouncedQuery, page, reload]);

  const reset = () => {
    setChannel(null);
    setChannelSearch("");
    setChannelPickerOpen(false);
    setType("all");
    setSort("newest");
    setQuery("");
    setPage(1);
  };
  const filtered = Boolean(channel || type !== "all" || sort !== "newest" || query);

  return (
    <section className="space-y-3" aria-label="Thư viện video YouTube">
      <ConfirmDialog open={Boolean(deleteTarget)} title="Xóa video vĩnh viễn khỏi YouTube?" description={`Video “${deleteTarget?.title ?? ''}” trên kênh “${deleteTarget?.channelTitle ?? ''}” sẽ bị xóa vĩnh viễn khỏi YouTube và không thể khôi phục. Chỉ bản video trên kênh này bị xóa. Bạn có chắc chắn muốn tiếp tục?`} confirmLabel="Xóa vĩnh viễn" destructive busy={deleting} onConfirm={() => void deleteVideo()} onCancel={() => { if (!deleting) setDeleteTarget(null); }} />
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">{notice}</p>}
      {deleteError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{deleteError}</p>}
      <VideoFilterBar
        channelPicker={
          <ChannelMultiSelect
            channel={channel}
            search={channelSearch}
            options={channelOptions}
            loading={channelOptionsLoading}
            open={channelPickerOpen}
            onOpenChange={setChannelPickerOpen}
            onSearchChange={setChannelSearch}
            onSelect={(option) => { setChannel(option); setChannelSearch(""); setChannelPickerOpen(false); setPage(1); }}
          />
        }
        type={type}
        sort={sort}
        query={query}
        onTypeChange={(value) => { setType(value); setPage(1); }}
        onSortChange={(value) => { setSort(value); setPage(1); }}
        onQueryChange={(value) => { setQuery(value); setPage(1); }}
      />
      {filtered && <FilterChips channel={channel} type={type} sort={sort} query={query} onChannelClear={() => { setChannel(null); setPage(1); }} onTypeClear={() => { setType("all"); setPage(1); }} onSortClear={() => { setSort("newest"); setPage(1); }} onQueryClear={() => { setQuery(""); setPage(1); }} onReset={reset} />}
      <ResultsToolbar total={total} page={page} loading={loading} layout={layout} trackAction={trackAction} onLayoutChange={setLayout} onReload={() => setReload((value) => value + 1)} />
      {error ? <EmptyState kind="error" message={error} onAction={() => setReload((value) => value + 1)} /> : loading ? <div className={layout === "grid" ? "grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" : "space-y-3"}>{Array.from({ length: 8 }, (_, index) => <VideoCardSkeleton key={index} />)}</div> : videos.length ? <VideoGrid videos={videos} layout={layout} onDelete={setDeleteTarget} /> : <EmptyState kind="empty" onAction={reset} />}
      {!loading && !error && total > 0 && <Pagination page={page} total={total} hasMore={hasMore} onPageChange={setPage} />}
    </section>
  );
}
