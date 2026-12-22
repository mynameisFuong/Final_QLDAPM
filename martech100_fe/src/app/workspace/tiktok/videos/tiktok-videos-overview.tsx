"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  useUrlFilterState,
  choiceFilterCodec,
  textFilterCodec,
} from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch, ApiError } from "@/lib/api-client";
import { appendAccessToken } from "@/lib/auth-token-store";
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CommentIcon,
  ExternalLinkIcon,
  ImageIcon,
  LikeIcon,
  PlayIcon,
  RefreshIcon,
  ShareIcon,
  TikTokIcon,
} from "@/app/workspace/components/icons";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import { TikTokVideoViewer } from "./tiktok-video-viewer";
import { ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import {
  TikTokPageHeader,
  VideoViewToggle,
  formatTikTokError,
  videoButton,
  videoUi,
} from "../workspace-ui";
import { videoFiltersCodec } from "./video-filters";
import { validRange } from "../workspace-filters";

type TikTokVideo = {
  id: string;
  title?: string;
  video_description?: string;
  duration?: number;
  cover_image_url?: string;
  embed_link?: string;
  has_media?: boolean;
  has_music?: boolean;
  music_title?: string;
  music_author?: string;
  share_url?: string;
  create_time?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  view_count?: number;
  content_type?: "VIDEO" | "PHOTO";
  source_type?: "POST" | "STORY";
  image_urls?: string[];
  account: TikTokAccount;
};

export type TikTokAllVideosResponse = {
  videos: TikTokVideo[];
  cursor?: number;
  hasMore: boolean;
  total: number;
  error?: string;
};

type Period = "all" | "7" | "30" | "90" | "custom";
const DEFAULT_FILTERS = {
  account: "all",
  contentType: "all",
  sourceType: "all",
  period: "all" as Period,
  from: "",
  to: "",
  minViews: "0",
  sort: "newest",
};
const VIEW_CODEC = choiceFilterCodec(["grid", "list"] as const);

function dateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function queryFor(
  filters: typeof DEFAULT_FILTERS,
  search: string,
  cursor?: number,
) {
  const query = new URLSearchParams();
  if (cursor !== undefined) query.set("cursor", String(cursor));
  if (filters.account !== "all") query.set("account", filters.account);
  if (filters.contentType !== "all")
    query.set("contentType", filters.contentType);
  if (filters.sourceType !== "all") query.set("sourceType", filters.sourceType);
  if (filters.minViews !== "0") query.set("minViews", filters.minViews);
  if (filters.sort !== "newest") query.set("sort", filters.sort);
  const keyword = search.trim();
  if (keyword) query.set("q", keyword);
  if (filters.period === "custom" && filters.from && filters.to) {
    query.set("from", filters.from);
    query.set("to", filters.to);
  } else if (filters.period !== "all" && filters.period !== "custom") {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - (Number(filters.period) - 1));
    query.set("from", dateValue(from));
    query.set("to", dateValue(to));
  }
  return query;
}

function compactNumber(value?: number) {
  return new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value || 0);
}

function formatDuration(seconds?: number) {
  const value = Math.max(0, seconds || 0);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function formatPublishedAt(
  timestamp: number | undefined,
  unknownLabel: string,
) {
  if (!timestamp) return unknownLabel;
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp * 1000));
}

function artworkSrc(openId: string, videoId: string, index?: number) {
  const base = `/api/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(videoId)}/artwork`;
  return appendAccessToken(
    index === undefined ? base : `${base}?index=${index}`,
  );
}

function Artwork({
  video,
  index,
  alt,
  photo = false,
}: {
  video: TikTokVideo;
  index?: number;
  alt: string;
  photo?: boolean;
}) {
  const src = artworkSrc(video.account.openId, video.id, index);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  if (failed) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#10192b] via-[#151d33] to-[#211534] px-6 text-center text-white/75">
        {photo ? (
          <ImageIcon className="h-12 w-12" />
        ) : (
          <TikTokIcon className="h-12 w-12" />
        )}
        <span className="line-clamp-3 text-xs font-medium">{alt}</span>
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      className="object-cover"
      onError={() => setFailedSrc(src)}
    />
  );
}

function AccountAvatar({ account }: { account: TikTokAccount }) {
  const [failed, setFailed] = useState(false);
  if (!account.avatarUrl || failed) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-white">
        <TikTokIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <Image
      src={account.avatarUrl}
      alt=""
      width={28}
      height={28}
      unoptimized
      className="h-7 w-7 shrink-0 rounded-full object-cover"
      onError={() => setFailed(true)}
    />
  );
}

function PhotoPreview({
  video,
  musicPlaying,
  onMusicStart,
  onMusicStop,
}: {
  video: TikTokVideo;
  musicPlaying: boolean;
  onMusicStart: () => void;
  onMusicStop: () => void;
}) {
  const t = useTranslations("workspaceTiktok.videosOverview");
  const imageCount =
    video.image_urls?.length || (video.cover_image_url ? 1 : 0);
  const [index, setIndex] = useState(0);
  const [musicError, setMusicError] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const openId = video.account.openId;

  useEffect(() => {
    if (!musicPlaying) audioRef.current?.pause();
  }, [musicPlaying]);

  const toggleMusic = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setMusicError(false);
    if (musicPlaying) {
      audio.pause();
      onMusicStop();
      return;
    }
    void audio
      .play()
      .then(onMusicStart)
      .catch(() => setMusicError(true));
  };

  return (
    <>
      {imageCount ? (
        <Artwork
          video={video}
          index={video.image_urls?.length ? index : undefined}
          alt={video.title || t("defaultPhotoAlt")}
          photo
        />
      ) : (
        <div className="flex h-full items-center justify-center text-white/70">
          <ImageIcon className="h-12 w-12" />
        </div>
      )}
      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
        <ImageIcon className="h-3.5 w-3.5" />
        {t("photoPostBadge")}
        {imageCount ? ` · ${index + 1}/${imageCount}` : ""}
      </span>
      {imageCount > 1 && (
        <>
          <button
            type="button"
            aria-label={t("previousImage")}
            onClick={() =>
              setIndex((current) => (current - 1 + imageCount) % imageCount)
            }
            className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={t("nextImage")}
            onClick={() => setIndex((current) => (current + 1) % imageCount)}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white"
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </>
      )}
      {video.has_music && (
        <>
          <audio
            ref={audioRef}
            src={appendAccessToken(
              `/api/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(video.id)}/music`,
            )}
            preload="none"
            onEnded={onMusicStop}
            onError={() => setMusicError(true)}
          />
          <button
            type="button"
            onClick={toggleMusic}
            className="absolute bottom-3 left-3 right-3 flex min-h-10 items-center gap-2 rounded-xl bg-black/75 px-3 py-2 text-left text-xs font-semibold text-white backdrop-blur hover:bg-black/90"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15">
              {musicPlaying ? "Ⅱ" : "♫"}
            </span>
            <span className="min-w-0 truncate">
              {musicError
                ? t("musicLoadError")
                : [video.music_title, video.music_author]
                    .filter(Boolean)
                    .join(" · ") || t("defaultMusicLabel")}
            </span>
          </button>
        </>
      )}
    </>
  );
}

function VideoCard({
  video,
  playingVideo,
  playingMusic,
  onPlayVideo,
  onPlayMusic,
  onStopMusic,
}: {
  video: TikTokVideo;
  playingVideo: boolean;
  playingMusic: boolean;
  onPlayVideo: () => void;
  onPlayMusic: () => void;
  onStopMusic: () => void;
}) {
  const t = useTranslations("workspaceTiktok.videosOverview");
  const [playbackError, setPlaybackError] = useState(false);
  const openId = video.account.openId;
  const title =
    video.title || video.video_description || t("untitledContent");
  return (
    <article className={`overflow-hidden ${videoUi.card}`}>
      <div className="relative aspect-[9/13] bg-slate-950">
        {video.content_type === "PHOTO" ? (
          <PhotoPreview
            video={video}
            musicPlaying={playingMusic}
            onMusicStart={onPlayMusic}
            onMusicStop={onStopMusic}
          />
        ) : playingVideo &&
          (video.account.connectionType === "PUBLIC_CRAWL" ||
            video.has_media) ? (
          <video
            src={appendAccessToken(
              `/api/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(video.id)}/media`,
            )}
            poster={artworkSrc(openId, video.id)}
            controls
            autoPlay
            playsInline
            preload="metadata"
            className="h-full w-full object-contain"
            onError={() => setPlaybackError(true)}
          />
        ) : playingVideo && video.embed_link ? (
          <iframe
            src={video.embed_link}
            title={title}
            allow="encrypted-media; fullscreen"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : (
          <Artwork video={video} alt={title} />
        )}
        {video.content_type !== "PHOTO" &&
          !playingVideo &&
          (video.account.connectionType === "PUBLIC_CRAWL" ||
            video.has_media ||
            video.embed_link) && (
            <button
              type="button"
              aria-label={t("playVideo")}
              onClick={onPlayVideo}
              className="absolute inset-0 flex items-center justify-center bg-black/10 hover:bg-black/25"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/65 text-white">
                <PlayIcon className="h-7 w-7" />
              </span>
            </button>
          )}
        {playbackError && (
          <div className="absolute inset-x-3 bottom-12 rounded-lg bg-black/80 px-3 py-2 text-center text-xs text-white">
            {t("playbackError")}
          </div>
        )}
        <span
          className={`absolute right-2 top-2 rounded-md px-2 py-1 text-[11px] font-semibold text-white ${video.source_type === "STORY" ? "bg-fuchsia-600/90" : "bg-blue-600/90"}`}
        >
          {video.source_type === "STORY" ? t("storyBadge") : t("postBadge")}
        </span>
        {video.content_type !== "PHOTO" && (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
            {formatDuration(video.duration)}
          </span>
        )}
      </div>
      <div className="p-4">
        <Link
          href={`/workspace/tiktok/accounts/${encodeURIComponent(openId)}/videos`}
          className="mb-3 flex min-w-0 items-center gap-2 rounded-lg bg-[#F6F8FC] p-2 dark:bg-slate-900"
        >
          <AccountAvatar account={video.account} />
          <span className="min-w-0 truncate text-xs font-semibold text-[#34465F] dark:text-slate-200">
            {video.account.displayName}
          </span>
        </Link>
        <h2 className="line-clamp-2 min-h-10 text-sm font-semibold text-[#17243D] dark:text-white">
          {title}
        </h2>
        <p className="mt-1 text-xs text-[#8290A8]">
          {formatPublishedAt(video.create_time, t("unknownDate"))}
        </p>
        <div className="mt-3 grid grid-cols-4 gap-1 text-center text-[11px] text-[#64748B] dark:text-slate-400">
          <span title={t("viewsLabel")}>
            <PlayIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.view_count)}
          </span>
          <span title={t("likesLabel")}>
            <LikeIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.like_count)}
          </span>
          <span title={t("commentsLabel")}>
            <CommentIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.comment_count)}
          </span>
          <span title={t("sharesLabel")}>
            <ShareIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.share_count)}
          </span>
        </div>
        {video.share_url && (
          <a
            href={video.share_url}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#EEF4FF] text-xs font-semibold text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300"
          >
            <ExternalLinkIcon className="h-4 w-4" />
            {t("viewOnTikTok")}
          </a>
        )}
        <Link
          href={`/workspace/tiktok/comments?${new URLSearchParams({ channel: openId, video: video.id })}`}
          className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#DCE4F1] text-xs font-semibold text-[#415674] dark:border-slate-700 dark:text-slate-200"
        >
          <CommentIcon className="h-4 w-4" />
          {t("readComments")}
        </Link>
      </div>
    </article>
  );
}

export function TikTokVideosOverview({
  accounts,
  initialVideos,
  initialError,
}: {
  accounts: TikTokAccount[];
  initialVideos: TikTokAllVideosResponse;
  initialError?: string;
}) {
  const u = useTranslations("workspaceTiktok.unified");
  const t = useTranslations("workspaceTiktok.videosOverview");
  const [view, setView] = useUrlFilterState("view", "grid", VIEW_CODEC);
  const [videos, setVideos] = useState(initialVideos.videos);
  const [cursor, setCursor] = useState(initialVideos.cursor);
  const [hasMore, setHasMore] = useState(initialVideos.hasMore);
  const [total, setTotal] = useState(initialVideos.total);
  const [filters, setFilters] = useUrlFilterState(
    "f",
    DEFAULT_FILTERS,
    videoFiltersCodec,
  );
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [error, setError] = useState<string | null>(initialError || null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedFilterCount =
    Number(filters.contentType !== "all") +
    Number(filters.sourceType !== "all") +
    Number(filters.minViews !== "0");
  const [playingMusicId, setPlayingMusicId] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const requestId = useRef(0);

  const loadVideos = useCallback(
    async (nextCursor?: number, append = false) => {
      const request = ++requestId.current;
      if (
        filters.period === "custom" &&
        !validRange(filters.from, filters.to)
      ) {
        setError(u("invalidRange"));
        setLoading(false);
        return null;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const payload = await apiFetch<TikTokAllVideosResponse>(
          `tiktok/videos?${queryFor(filters, search, nextCursor)}`,
        );
        if (request !== requestId.current) return null;
        setVideos((current) =>
          append ? [...current, ...payload.videos] : payload.videos,
        );
        setCursor(payload.cursor);
        setHasMore(payload.hasMore);
        setTotal(payload.total);
        return payload;
      } catch (caughtError) {
        if (request !== requestId.current) return null;
        setError(
          caughtError instanceof ApiError || caughtError instanceof Error
            ? caughtError.message
            : t("loadError"),
        );
        return null;
      } finally {
        if (request === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filters, search, t, u],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadVideos(), 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loadVideos]);

  const activeFilterCount = useMemo(
    () =>
      [
        filters.account !== "all",
        filters.contentType !== "all",
        filters.sourceType !== "all",
        filters.period !== "all",
        filters.minViews !== "0",
        filters.sort !== "newest",
      ].filter(Boolean).length,
    [filters],
  );

  const synchronize = async () => {
    setSyncing(true);
    setSyncProgress("");
    setError(null);
    try {
      const job = await syncAllTikTok({
        onProgress: (progress) =>
          setSyncProgress(`${progress.completed}/${progress.total}`),
      });
      await loadVideos();
      if (job.failed.length)
        setError(
          t("syncError", {
            succeeded: job.succeeded,
            total: job.total,
            failed: job.failed.length,
          }),
        );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error ? caughtError.message : u("loadError"),
      );
    } finally {
      setSyncing(false);
      setSyncProgress("");
    }
  };

  const showNextVideo = async () => {
    if (viewerIndex === null) return;
    if (viewerIndex < videos.length - 1) {
      setViewerIndex(viewerIndex + 1);
      return;
    }
    if (!hasMore || cursor === undefined || loadingMore) return;
    const payload = await loadVideos(cursor, true);
    if (payload?.videos.length) setViewerIndex(viewerIndex + 1);
  };

  const inputClass =
    "h-9 w-full rounded-xl border border-app-border bg-app-field px-3 text-[13px] font-medium text-app-ink outline-none focus:border-app-primary focus:ring-2 focus:ring-app-primary/15";
  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-videos"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={u("searchVideos")}
      mobileTitle={u("videosTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <TikTokPageHeader
          page="videos"
          actions={
            <button
              type="button"
              className={videoButton}
              disabled={syncing || !accounts.length}
              onClick={() => void synchronize()}
            >
              <RefreshIcon
                className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing
                ? u("syncProgress", { progress: syncProgress })
                : u("syncAll")}
            </button>
          }
        />

        <section className="mb-5 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_8px_30px_rgba(29,55,99,0.04)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-end gap-3">
            {/* Cursor extensions can decorate labels before React hydrates. */}
            <label
              suppressHydrationWarning
              className="min-w-[160px] flex-1 text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              {u("channel")}
              <span className="relative mt-1.5 block">
                <select
                  value={filters.account}
                  onChange={(event) =>
                    setFilters((current) => ({
                      ...current,
                      account: event.target.value,
                    }))
                  }
                  className={`${inputClass} appearance-none pr-8`}
                >
                  <option value="all">{u("allChannels")}</option>
                  {accounts.map((account) => (
                    <option key={account.openId} value={account.openId}>
                      {account.displayName}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
              </span>
            </label>
            <label
              suppressHydrationWarning
              className="min-w-[155px] flex-1 text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              {u("period")}
              <span className="relative mt-1.5 block">
                <select
                  value={filters.period}
                  onChange={(event) =>
                    setFilters((current) => ({
                      ...current,
                      period: event.target.value as Period,
                    }))
                  }
                  className={`${inputClass} appearance-none pr-8`}
                >
                  <option value="all">{u("allTime")}</option>
                  <option value="7">{u("days", { count: 7 })}</option>
                  <option value="30">{u("days", { count: 30 })}</option>
                  <option value="90">{u("days", { count: 90 })}</option>
                  <option value="custom">{u("custom")}</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
              </span>
            </label>
            <label
              suppressHydrationWarning
              className="min-w-[150px] flex-1 text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              {u("sort")}
              <span className="relative mt-1.5 block">
                <select
                  value={filters.sort}
                  onChange={(event) =>
                    setFilters((current) => ({
                      ...current,
                      sort: event.target.value,
                    }))
                  }
                  className={`${inputClass} appearance-none pr-8`}
                >
                  <option value="newest">{u("newest")}</option>
                  <option value="oldest">{u("oldest")}</option>
                  <option value="views">{u("views")}</option>
                  <option value="engagement">{u("engagement")}</option>
                  <option value="comments">{u("commentsMetric")}</option>
                  <option value="shares">{u("shares")}</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
              </span>
            </label>
            <div className="relative shrink-0">
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition ${
                  advancedFilterCount > 0 || advancedOpen
                    ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200"
                    : "border-[#DCE4F0] bg-white text-[#334155] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Bộ lọc nâng cao
                {advancedFilterCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[10px] font-bold text-white">
                    {advancedFilterCount}
                  </span>
                )}
              </button>
              {advancedOpen && (
                <div className="absolute right-0 top-12 z-30 w-72 rounded-2xl border border-[#DCE4F0] bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-[#0F1D33]">
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-[#52627A] dark:text-slate-300">
                      {u("type")}
                      <span className="relative mt-1.5 block">
                        <select
                          value={filters.contentType}
                          onChange={(event) =>
                            setFilters((current) => ({ ...current, contentType: event.target.value }))
                          }
                          className={`${inputClass} appearance-none pr-8`}
                        >
                          <option value="all">{u("allTypes")}</option>
                          <option value="VIDEO">Video</option>
                          <option value="PHOTO">{u("photo")}</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
                      </span>
                    </label>
                    <label className="block text-xs font-semibold text-[#52627A] dark:text-slate-300">
                      {u("source")}
                      <span className="relative mt-1.5 block">
                        <select
                          value={filters.sourceType}
                          onChange={(event) =>
                            setFilters((current) => ({ ...current, sourceType: event.target.value }))
                          }
                          className={`${inputClass} appearance-none pr-8`}
                        >
                          <option value="all">{u("allSources")}</option>
                          <option value="POST">{u("post")}</option>
                          <option value="STORY">Story</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
                      </span>
                    </label>
                    <label className="block text-xs font-semibold text-[#52627A] dark:text-slate-300">
                      {u("minViews")}
                      <span className="relative mt-1.5 block">
                        <select
                          value={filters.minViews}
                          onChange={(event) =>
                            setFilters((current) => ({ ...current, minViews: event.target.value }))
                          }
                          className={`${inputClass} appearance-none pr-8`}
                        >
                          <option value="0">{u("minViewsAll")}</option>
                          <option value="1000">{t("minViews1000")}</option>
                          <option value="10000">{t("minViews10000")}</option>
                          <option value="100000">{t("minViews100000")}</option>
                          <option value="1000000">{t("minViews1000000")}</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" />
                      </span>
                    </label>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((current) => ({
                          ...current,
                          contentType: "all",
                          sourceType: "all",
                          minViews: "0",
                        }))
                      }
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                    >
                      Đặt lại
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdvancedOpen(false)}
                      className="rounded-lg bg-app-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-app-primary-hover"
                    >
                      Xong
                    </button>
                  </div>
                </div>
              )}
            </div>
            {(activeFilterCount > 0 || search) && (
              <button
                type="button"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setSearch("");
                }}
                title={u("clear")}
                aria-label={u("clear")}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DCE4F0] bg-white text-[#52627A] transition hover:bg-slate-50 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {filters.period === "custom" && (
            <div className="mt-3 flex flex-wrap gap-3">
              <label
                suppressHydrationWarning
                className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
              >
                {u("from")}{" "}
                <input
                  type="date"
                  value={filters.from}
                  onChange={(event) =>
                    setFilters((current) => ({
                      ...current,
                      from: event.target.value,
                    }))
                  }
                  className={`mt-1.5 ${inputClass}`}
                />
              </label>
              <label
                suppressHydrationWarning
                className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
              >
                {u("to")}{" "}
                <input
                  type="date"
                  value={filters.to}
                  onChange={(event) =>
                    setFilters((current) => ({
                      ...current,
                      to: event.target.value,
                    }))
                  }
                  className={`mt-1.5 ${inputClass}`}
                />
              </label>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EDF5] pt-3 dark:border-slate-800">
            <p className="text-sm text-app-ink-muted">
              {u("results", { count: total })}
              {activeFilterCount
                ? u("activeFilters", { count: activeFilterCount })
                : ""}
            </p>
            <VideoViewToggle
              value={view}
              onChange={setView}
              gridLabel={u("gridView")}
              listLabel={u("listView")}
            />
            {(activeFilterCount > 0 || search) && (
              <button
                type="button"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setSearch("");
                }}
                className="text-sm font-semibold text-blue-600 hover:underline"
              >
                {u("clear")}{" "}
              </button>
            )}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200"
          >
            <div className="flex min-w-0 flex-1 gap-3">
              <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <span>{formatTikTokError(error)}</span>
            </div>
            <Link
              href="/platforms/connections?platform=tiktok&manage=tiktok"
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100"
            >
              Kiểm tra kết nối →
            </Link>
          </div>
        )}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <div
                key={index}
                className="aspect-[3/4] animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800"
              />
            ))}
          </div>
        ) : videos.length ? (
          <>
            <section
              className={
                view === "grid"
                  ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  : "space-y-3"
              }
            >
              {videos.map((video, index) => {
                const contentKey = `${video.account.openId}:${video.id}`;
                return view === "list" ? (
                  <article
                    key={contentKey}
                    className={`${videoUi.card} flex flex-wrap items-center justify-between gap-4 p-4`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                        {video.cover_image_url || video.image_urls?.length ? (
                          <Artwork
                            video={video}
                            alt={video.title || t("untitledContent")}
                            photo={video.content_type === "PHOTO"}
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-white/60">
                            <TikTokIcon className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-white ${video.source_type === "STORY" ? "bg-fuchsia-600/90" : "bg-blue-600/90"}`}
                          >
                            {video.source_type === "STORY"
                              ? t("storyBadge")
                              : t("postBadge")}
                          </span>
                          {video.content_type === "PHOTO" && (
                            <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-200">
                              {t("photoPostBadge")}
                            </span>
                          )}
                          <span className={`text-[11px] ${videoUi.textMuted}`}>
                            {formatPublishedAt(
                              video.create_time,
                              t("unknownDate"),
                            )}
                          </span>
                        </div>
                        <h2
                          className={`mt-1 line-clamp-1 font-semibold ${videoUi.textPrimary}`}
                        >
                          {video.title ||
                            video.video_description ||
                            t("untitledContent")}
                        </h2>
                        <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                          {video.account.displayName} · {u("views")}:{" "}
                          {compactNumber(video.view_count)} ·{" "}
                          {u("interactions")}:{" "}
                          {compactNumber(
                            (video.like_count ?? 0) +
                              (video.comment_count ?? 0) +
                              (video.share_count ?? 0),
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={videoButton}
                        onClick={() => {
                          setViewerIndex(index);
                          setPlayingMusicId(null);
                        }}
                      >
                        {u("preview")}
                      </button>
                      {video.share_url && (
                        <a
                          className={videoButton}
                          href={video.share_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {u("openOriginal")}
                        </a>
                      )}
                      <Link
                        className={videoButton}
                        href={`/workspace/tiktok/comments?${new URLSearchParams({ channel: video.account.openId, video: video.id })}`}
                      >
                        {u("goComments")}
                      </Link>
                    </div>
                  </article>
                ) : (
                  <VideoCard
                    key={contentKey}
                    video={video}
                    playingVideo={false}
                    playingMusic={playingMusicId === contentKey}
                    onPlayVideo={() => {
                      setViewerIndex(index);
                      setPlayingMusicId(null);
                    }}
                    onPlayMusic={() => setPlayingMusicId(contentKey)}
                    onStopMusic={() =>
                      setPlayingMusicId((current) =>
                        current === contentKey ? null : current,
                      )
                    }
                  />
                );
              })}
            </section>
            {hasMore && (
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadVideos(cursor, true)}
                  disabled={loadingMore || cursor === undefined}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#DCE4F1] bg-white px-5 text-sm font-semibold text-[#415674] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <RefreshIcon
                    className={`h-4 w-4 ${loadingMore ? "animate-spin" : ""}`}
                  />
                  {u(loadingMore ? "loading" : "more")}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CED8E8] bg-white px-6 text-center dark:border-slate-700 dark:bg-[#111827]">
            <TikTokIcon className="mb-3 h-10 w-10 text-[#8290A8]" />
            <h2 className="font-semibold text-[#17243D] dark:text-white">
              {u("noVideos")}{" "}
            </h2>
            <p className="mt-1 text-sm text-app-ink-muted">
              {u("noVideosDescription")}{" "}
            </p>
          </div>
        )}
      </main>
      {viewerIndex !== null && videos[viewerIndex] && (
        <TikTokVideoViewer
          key={`${videos[viewerIndex].account.openId}:${videos[viewerIndex].id}`}
          video={videos[viewerIndex]}
          position={viewerIndex + 1}
          total={total}
          canPrevious={viewerIndex > 0}
          canNext={
            viewerIndex < videos.length - 1 ||
            (hasMore && cursor !== undefined && !loadingMore)
          }
          onPrevious={() =>
            setViewerIndex((current) =>
              current === null ? null : Math.max(0, current - 1),
            )
          }
          onNext={() => void showNextVideo()}
          onClose={() => setViewerIndex(null)}
        />
      )}
    </DashboardShell>
  );
}
