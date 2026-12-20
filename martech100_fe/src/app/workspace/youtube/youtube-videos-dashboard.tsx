"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Heart,
  MessageCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { apiFetch, ApiError } from "@/lib/api-client";
import { loadYouTubeChannelDirectory } from "./channel-directory";
import {
  choiceFilterCodec,
  positiveNumberFilterCodec,
  textFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import {
  VideoPageHeader,
  VideoPeriodFilter,
  VideoViewToggle,
  addDaysIso,
  computePeriodRange,
  formatVideoCompact,
  formatVideoDate,
  formatVideoNumber,
  todayIsoDate,
  videoUi,
  type VideoPeriodValue,
} from "@/app/workspace/video-shared";
import type { YouTubeChannel } from "./youtube-types";

type VideoTypeFilter = "all" | "video" | "shorts";
type VideoSortFilter = "newest" | "oldest" | "views" | "engagement";

const TYPE_CODEC = choiceFilterCodec<VideoTypeFilter>([
  "all",
  "video",
  "shorts",
]);
const SORT_CODEC = choiceFilterCodec<VideoSortFilter>([
  "newest",
  "oldest",
  "views",
  "engagement",
]);
const PERIOD_CODEC = choiceFilterCodec<VideoPeriodValue>([
  "all",
  "7",
  "30",
  "90",
  "custom",
]);

type VideoRow = {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  contentType: string;
  thumbnail: string | null;
  publishedAt: string | null;
  duration: string | null;
  views: string | null;
  likes: string | null;
  dislikes: string | null;
  comments: string | null;
};

export function YouTubeVideosDashboard() {
  const t = useTranslations("workspaceYoutube");
  const today = todayIsoDate();

  const [channelId, setChannelId] = useUrlFilterState(
    "channel",
    "all",
    textFilterCodec,
  );
  const [type, setType] = useUrlFilterState<VideoTypeFilter>(
    "type",
    "all",
    TYPE_CODEC,
  );
  const [sort, setSort] = useUrlFilterState<VideoSortFilter>(
    "sort",
    "newest",
    SORT_CODEC,
  );
  const [period, setPeriod] = useUrlFilterState<VideoPeriodValue>(
    "period",
    "all",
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
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [page, setPage] = useUrlFilterState(
    "page",
    1,
    positiveNumberFilterCodec,
  );

  const [debouncedQuery, setDebouncedQuery] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [channels, setChannels] = useState<YouTubeChannel[]>([]);
  const [videos, setVideos] = useState<VideoRow[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VideoRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const range = useMemo(
    () => computePeriodRange(period, customFrom, customTo),
    [period, customFrom, customTo],
  );

  const connectedChannelIds = useMemo(
    () =>
      new Set(
        channels
          .filter((ch) => ch.managementStatus === "CONNECTED")
          .map((ch) => ch.id),
      ),
    [channels],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadYouTubeChannelDirectory(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setChannels(res);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const loadVideos = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          type,
          sort,
        });
        if (channelId && channelId !== "all")
          params.set("channelId", channelId);
        if (debouncedQuery) params.set("q", debouncedQuery);
        if (range) {
          params.set("dateFrom", range.from);
          params.set("dateTo", range.to);
        }
        const data = await apiFetch<{
          videos?: VideoRow[];
          total?: number;
          hasMore?: boolean;
        }>(`youtube/videos?${params}`, { signal });
        if (!signal?.aborted) {
          setVideos(data.videos ?? []);
          setTotal(data.total ?? 0);
          setHasMore(Boolean(data.hasMore));
        }
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : "Không tải được danh sách video YouTube.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [channelId, debouncedQuery, page, range, sort, type],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch filtered YouTube videos on filter/page change
    void loadVideos(controller.signal);
    return () => controller.abort();
  }, [loadVideos]);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      if (channelId && channelId !== "all") {
        const res = await apiFetch<{ synced?: number }>(
          `youtube/channels/${encodeURIComponent(channelId)}/sync`,
          { method: "POST" },
        );
        setNotice(`Đã đồng bộ ${res.synced ?? 0} video cho kênh đang chọn.`);
      } else {
        const res = await apiFetch<{ synced: number; total: number }>(
          "youtube/sync",
          { method: "POST" },
        );
        setNotice(`Đã đồng bộ ${res.synced}/${res.total} kênh YouTube.`);
      }
      await loadVideos();
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể đồng bộ video YouTube.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `youtube/channels/${encodeURIComponent(deleteTarget.channelId)}/videos/${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" },
      );
      setNotice(`Đã xóa video “${deleteTarget.title}” khỏi YouTube.`);
      setDeleteTarget(null);
      if (videos.length === 1 && page > 1) setPage(page - 1);
      else await loadVideos();
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không xóa được video trên YouTube.",
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-videos"
      searchValue={query}
      onSearchChange={(v) => {
        setQuery(v);
        setPage(1);
      }}
      searchPlaceholder={t("videos.searchPlaceholder")}
      mobileTitle={t("videos.title")}
    >
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa video khỏi YouTube?"
        description={`Video “${deleteTarget?.title ?? ""}” sẽ bị xóa vĩnh viễn trên YouTube và không thể khôi phục.`}
        confirmLabel={t("videos.deleteVideo")}
        destructive
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      <main className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.videos") },
          ]}
          title={t("videos.title")}
          description={t("videos.description")}
          actions={
            <>
              <button
                type="button"
                onClick={() => void handleSync()}
                disabled={syncing}
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? t("common.syncing") : t("common.sync")}
              </button>
              <Link
                href="/workspace/youtube/upload"
                className={`h-9 ${videoUi.primaryButton} ${videoUi.focusRing}`}
              >
                <Upload className="h-3.5 w-3.5" />
                {t("nav.upload")}
              </Link>
            </>
          }
        />

        {/* Unified Filter Bar */}
        <section className={`${videoUi.card} p-4`}>
          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className={`flex h-9 min-w-[200px] flex-1 items-center gap-2 px-3 ${videoUi.input}`}
            >
              <Search className={`h-3.5 w-3.5 shrink-0 ${videoUi.textMuted}`} />
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder={t("videos.searchPlaceholder")}
                className="w-full bg-transparent text-xs outline-none"
              />
            </label>

            <select
              aria-label="Lọc theo kênh"
              value={channelId}
              onChange={(event) => {
                setChannelId(event.target.value);
                setPage(1);
              }}
              className={`h-9 max-w-[210px] px-3 text-xs font-semibold ${videoUi.input}`}
            >
              <option value="all">{t("common.allChannels")}</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Loại video"
              value={type}
              onChange={(event) => {
                setType(event.target.value as VideoTypeFilter);
                setPage(1);
              }}
              className={`h-9 px-3 text-xs font-semibold ${videoUi.input}`}
            >
              <option value="all">{t("videos.allTypes")}</option>
              <option value="video">{t("videos.typeVideo")}</option>
              <option value="shorts">{t("videos.typeShorts")}</option>
            </select>

            <VideoPeriodFilter
              period={period}
              from={customFrom}
              to={customTo}
              includeAll
              onPeriodChange={(next) => {
                setPeriod(next);
                setPage(1);
              }}
              onFromChange={(next) => {
                setCustomFrom(next);
                setPage(1);
              }}
              onToChange={(next) => {
                setCustomTo(next);
                setPage(1);
              }}
            />

            <select
              aria-label="Sắp xếp"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as VideoSortFilter);
                setPage(1);
              }}
              className={`h-9 px-3 text-xs font-semibold ${videoUi.input}`}
            >
              <option value="newest">{t("videos.sortNewest")}</option>
              <option value="oldest">{t("videos.sortOldest")}</option>
              <option value="views">{t("videos.sortViews")}</option>
              <option value="engagement">{t("videos.sortEngagement")}</option>
            </select>
          </div>

          <div
            className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${videoUi.divider}`}
          >
            <p className={`text-xs font-medium ${videoUi.textSecondary}`}>
              Hiển thị{" "}
              <strong className={videoUi.textPrimary}>
                {formatVideoNumber(total)}
              </strong>{" "}
              video
            </p>
            <VideoViewToggle value={layout} onChange={setLayout} />
          </div>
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

        {/* Results */}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((idx) => (
              <div
                key={idx}
                className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
              />
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div
            className={`${videoUi.card} flex flex-col items-center justify-center gap-2 px-6 py-14 text-center`}
          >
            <Video className={`h-8 w-8 ${videoUi.textMuted}`} />
            <p className={`text-sm font-semibold ${videoUi.textPrimary}`}>
              Không có video nào khớp bộ lọc
            </p>
            <p className={`text-xs ${videoUi.textMuted}`}>
              Thử đổi bộ lọc hoặc bấm Đồng bộ để tải video mới từ YouTube.
            </p>
          </div>
        ) : layout === "grid" ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {videos.map((video) => {
              const canDelete = connectedChannelIds.has(video.channelId);
              return (
                <article
                  key={video.id}
                  className={`${videoUi.card} flex flex-col overflow-hidden`}
                >
                  <a
                    href={`https://www.youtube.com/watch?v=${video.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="relative aspect-video w-full overflow-hidden bg-slate-900"
                  >
                    {video.thumbnail ? (
                      <Image
                        unoptimized
                        src={`/api/youtube/image?url=${encodeURIComponent(video.thumbnail)}`}
                        alt={video.title}
                        fill
                        className="object-cover transition duration-300 hover:scale-[1.03]"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center">
                        <Video className="h-8 w-8 text-slate-500" />
                      </span>
                    )}
                    <span className="absolute left-2.5 top-2.5 rounded-md bg-slate-950/75 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      {video.contentType === "SHORTS" ? "Shorts" : "Video"}
                    </span>
                  </a>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h3
                        className={`line-clamp-2 text-[13.5px] font-bold leading-5 ${videoUi.textPrimary}`}
                        title={video.title}
                      >
                        {video.title}
                      </h3>
                      <p
                        className={`mt-1 truncate text-[11.5px] ${videoUi.textMuted}`}
                      >
                        {video.channelTitle} ·{" "}
                        {formatVideoDate(video.publishedAt)}
                      </p>
                    </div>

                    <div className="mt-3 space-y-3">
                      <div
                        className={`flex items-center justify-between gap-2 text-xs ${videoUi.textSecondary}`}
                      >
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Eye className="h-3.5 w-3.5" />
                          {formatVideoCompact(video.views)}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Heart className="h-3.5 w-3.5" />
                          {formatVideoCompact(video.likes)}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {formatVideoCompact(video.comments)}
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-2 border-t pt-2.5 ${videoUi.divider}`}
                      >
                        <Link
                          href={`/workspace/youtube/comments?channel=${encodeURIComponent(video.channelId)}&video=${encodeURIComponent(video.id)}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t("common.goToComments")}
                        </Link>
                        <div className="flex items-center gap-1">
                          {canDelete && (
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
                          )}
                          <a
                            href={`https://www.youtube.com/watch?v=${video.id}`}
                            target="_blank"
                            rel="noreferrer"
                            title={t("common.openYoutube")}
                            className={`rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.08] ${videoUi.textMuted}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(video)}
                              title={t("videos.deleteVideo")}
                              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <section className={`${videoUi.card} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead
                  className={`border-b text-[11px] uppercase tracking-wide ${videoUi.divider} ${videoUi.textMuted}`}
                >
                  <tr>
                    <th className="px-5 py-3 font-semibold">Video</th>
                    <th className="px-3 py-3 font-semibold">Kênh</th>
                    <th className="px-3 py-3 font-semibold">Loại</th>
                    <th className="px-3 py-3 font-semibold">Ngày đăng</th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Lượt xem
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Thích
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">
                      Bình luận
                    </th>
                    <th className="px-5 py-3 text-right font-semibold">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${videoUi.divider}`}>
                  {videos.map((video) => {
                    const canDelete = connectedChannelIds.has(video.channelId);
                    return (
                      <tr
                        key={video.id}
                        className="transition hover:bg-[#F7FAFE] dark:hover:bg-white/[0.025]"
                      >
                        <td className="max-w-[340px] px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="relative h-10 w-[72px] shrink-0 overflow-hidden rounded-lg bg-slate-900">
                              {video.thumbnail && (
                                <Image
                                  unoptimized
                                  src={`/api/youtube/image?url=${encodeURIComponent(video.thumbnail)}`}
                                  alt=""
                                  fill
                                  className="object-cover"
                                />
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
                        <td className={`px-3 py-3 ${videoUi.textMuted}`}>
                          {video.contentType === "SHORTS" ? "Shorts" : "Video"}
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
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              href={`/workspace/youtube/comments?channel=${encodeURIComponent(video.channelId)}&video=${encodeURIComponent(video.id)}`}
                              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-blue-50 dark:text-[#60A5FA] dark:hover:bg-blue-500/10"
                            >
                              {t("common.goToComments")}
                            </Link>
                            {canDelete && (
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
                            )}
                            <a
                              href={`https://www.youtube.com/watch?v=${video.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className={`rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.08] ${videoUi.textMuted}`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(video)}
                                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {(page > 1 || hasMore) && (
          <div className="flex items-center justify-between pt-1">
            <span className={`text-xs ${videoUi.textMuted}`}>Trang {page}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage(page - 1)}
                className={`h-8 ${videoUi.secondaryButton}`}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Trước
              </button>
              <button
                type="button"
                disabled={!hasMore || loading}
                onClick={() => setPage(page + 1)}
                className={`h-8 ${videoUi.secondaryButton}`}
              >
                Tiếp
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </main>
    </DashboardShell>
  );
}
