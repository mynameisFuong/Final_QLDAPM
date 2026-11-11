"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
type Filters = {
  account: string;
  contentType: string;
  sourceType: string;
  period: Period;
  from: string;
  to: string;
  minViews: string;
  sort: string;
};

const DEFAULT_FILTERS: Filters = {
  account: "all",
  contentType: "all",
  sourceType: "all",
  period: "all",
  from: "",
  to: "",
  minViews: "0",
  sort: "newest",
};

function dateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function queryFor(filters: Filters, search: string, cursor?: number) {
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
  } else if (filters.period !== "all") {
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
  return appendAccessToken(index === undefined ? base : `${base}?index=${index}`);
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
          alt={video.title || "Bài ảnh TikTok"}
          photo
        />
      ) : (
        <div className="flex h-full items-center justify-center text-white/70">
          <ImageIcon className="h-12 w-12" />
        </div>
      )}
      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
        <ImageIcon className="h-3.5 w-3.5" />
        Bài ảnh{imageCount ? ` · ${index + 1}/${imageCount}` : ""}
      </span>
      {imageCount > 1 && (
        <>
          <button
            type="button"
            aria-label="Ảnh trước"
            onClick={() =>
              setIndex((current) => (current - 1 + imageCount) % imageCount)
            }
            className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Ảnh tiếp theo"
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
            src={appendAccessToken(`/api/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(video.id)}/music`)}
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
                ? "Không thể tải nhạc"
                : [video.music_title, video.music_author]
                    .filter(Boolean)
                    .join(" · ") || "Âm thanh TikTok"}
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
    video.title || video.video_description || "Nội dung không có tiêu đề";
  return (
    <article className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white shadow-[0_8px_30px_rgba(29,55,99,0.05)] dark:border-slate-800 dark:bg-[#111827]">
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
            src={appendAccessToken(`/api/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(video.id)}/media`)}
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
              aria-label="Phát video"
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
            Không thể phát nguồn hiện tại. Hãy đồng bộ lại hoặc mở trên TikTok.
          </div>
        )}
        <span
          className={`absolute right-2 top-2 rounded-md px-2 py-1 text-[11px] font-semibold text-white ${video.source_type === "STORY" ? "bg-fuchsia-600/90" : "bg-blue-600/90"}`}
        >
          {video.source_type === "STORY" ? "Story" : "Bài đăng"}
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
          <span title="Lượt xem">
            <PlayIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.view_count)}
          </span>
          <span title="Lượt thích">
            <LikeIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.like_count)}
          </span>
          <span title="Bình luận">
            <CommentIcon className="mx-auto mb-1 h-4 w-4" />
            {compactNumber(video.comment_count)}
          </span>
          <span title="Chia sẻ">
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
            Xem trên TikTok
          </a>
        )}
        <Link
          href={`/workspace/tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(video.id)}/comments`}
          className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#DCE4F1] text-xs font-semibold text-[#415674] dark:border-slate-700 dark:text-slate-200"
        >
          <CommentIcon className="h-4 w-4" />
          Đọc bình luận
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
  const t = useTranslations("workspaceTiktok.videosOverview");
  const [videos, setVideos] = useState(initialVideos.videos);
  const [cursor, setCursor] = useState(initialVideos.cursor);
  const [hasMore, setHasMore] = useState(initialVideos.hasMore);
  const [total, setTotal] = useState(initialVideos.total);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [error, setError] = useState<string | null>(initialError || null);
  const [playingMusicId, setPlayingMusicId] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const initialRender = useRef(true);

  const loadVideos = useCallback(
    async (nextCursor?: number, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const payload = await apiFetch<TikTokAllVideosResponse>(
          `tiktok/videos?${queryFor(filters, search, nextCursor)}`,
        );
        setVideos((current) =>
          append ? [...current, ...payload.videos] : payload.videos,
        );
        setCursor(payload.cursor);
        setHasMore(payload.hasMore);
        setTotal(payload.total);
        return payload;
      } catch (caughtError) {
        setError(
          caughtError instanceof ApiError || caughtError instanceof Error
            ? caughtError.message
            : "Không thể tải video TikTok.",
        );
        return null;
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filters, search],
  );

  useEffect(() => {
    if (initialRender.current) {
      initialRender.current = false;
      return;
    }
    const timer = window.setTimeout(() => void loadVideos(), 300);
    return () => window.clearTimeout(timer);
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
          `Đã đồng bộ ${job.succeeded}/${job.total} tài khoản; ${job.failed.length} tài khoản chưa cập nhật được. Dữ liệu cũ vẫn được giữ nguyên.`,
        );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không thể đồng bộ TikTok.",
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
    "h-10 w-full rounded-xl border border-[#DCE4F0] bg-white px-3 text-sm font-medium text-[#34465F] outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200";
  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-videos"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Tìm nội dung hoặc tên kênh..."
      mobileTitle="Video TikTok"
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/" className="hover:text-blue-600">
                Martech100
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span>Video TikTok</span>
            </nav>
            <h1 className="text-[28px] font-bold tracking-[-0.04em] text-[#13213A] dark:text-white">
              Video TikTok
            </h1>
            <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-400">
              Toàn bộ bài đăng, bài ảnh và story từ các tài khoản bạn được phép
              quản lý.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void synchronize()}
            disabled={syncing || accounts.length === 0}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#DCE4F1] bg-white px-4 text-sm font-semibold text-[#415674] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshIcon
              className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
            />
            {syncing ? `Đang đồng bộ ${syncProgress}` : "Đồng bộ tất cả"}
          </button>
        </header>

        <section className="mb-5 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_8px_30px_rgba(29,55,99,0.04)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {/* Cursor extensions can decorate labels before React hydrates. */}
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Tài khoản
              <select
                value={filters.account}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    account: event.target.value,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="all">Tất cả tài khoản</option>
                {accounts.map((account) => (
                  <option key={account.openId} value={account.openId}>
                    {account.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Loại nội dung
              <select
                value={filters.contentType}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    contentType: event.target.value,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="all">Tất cả định dạng</option>
                <option value="VIDEO">Video</option>
                <option value="PHOTO">Bài ảnh</option>
              </select>
            </label>
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Nguồn nội dung
              <select
                value={filters.sourceType}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    sourceType: event.target.value,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="all">Bài đăng & story</option>
                <option value="POST">Bài đăng</option>
                <option value="STORY">Story</option>
              </select>
            </label>
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Thời gian
              <select
                value={filters.period}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    period: event.target.value as Period,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="all">Toàn bộ thời gian</option>
                <option value="7">7 ngày qua</option>
                <option value="30">30 ngày qua</option>
                <option value="90">90 ngày qua</option>
                <option value="custom">Tùy chọn ngày</option>
              </select>
            </label>
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Lượt xem
              <select
                value={filters.minViews}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    minViews: event.target.value,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="0">Tất cả lượt xem</option>
                <option value="1000">Từ 1.000</option>
                <option value="10000">Từ 10.000</option>
                <option value="100000">Từ 100.000</option>
                <option value="1000000">Từ 1 triệu</option>
              </select>
            </label>
            <label
              suppressHydrationWarning
              className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
            >
              Sắp xếp
              <select
                value={filters.sort}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    sort: event.target.value,
                  }))
                }
                className={`mt-1.5 ${inputClass}`}
              >
                <option value="newest">Mới nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="views">Lượt xem cao nhất</option>
                <option value="likes">Lượt thích cao nhất</option>
                <option value="comments">Bình luận nhiều nhất</option>
                <option value="shares">Chia sẻ nhiều nhất</option>
              </select>
            </label>
          </div>
          {filters.period === "custom" && (
            <div className="mt-3 flex flex-wrap gap-3">
              <label
                suppressHydrationWarning
                className="text-xs font-semibold text-[#52627A] dark:text-slate-300"
              >
                Từ ngày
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
                Đến ngày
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
            <p className="text-sm text-[#71819A] dark:text-slate-400">
              <strong className="text-[#263956] dark:text-white">
                {total.toLocaleString("vi-VN")}
              </strong>{" "}
              nội dung phù hợp
              {activeFilterCount
                ? ` · ${activeFilterCount} bộ lọc đang dùng`
                : ""}
            </p>
            {(activeFilterCount > 0 || search) && (
              <button
                type="button"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setSearch("");
                }}
                className="text-sm font-semibold text-blue-600 hover:underline"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="mb-5 flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200"
          >
            <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{error}</span>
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
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {videos.map((video, index) => {
                const contentKey = `${video.account.openId}:${video.id}`;
                return (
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
                  {loadingMore ? "Đang tải..." : "Tải thêm"}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CED8E8] bg-white px-6 text-center dark:border-slate-700 dark:bg-[#111827]">
            <TikTokIcon className="mb-3 h-10 w-10 text-[#8290A8]" />
            <h2 className="font-semibold text-[#17243D] dark:text-white">
              Không có nội dung phù hợp
            </h2>
            <p className="mt-1 text-sm text-[#71819A] dark:text-slate-400">
              Thử xóa bớt bộ lọc hoặc đồng bộ lại các tài khoản TikTok.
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
