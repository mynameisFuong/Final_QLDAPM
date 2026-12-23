"use client";
import { useAuth } from "@/context/AuthContext";

import Image from "next/image";
import Link from "next/link";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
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

type TikTokAccountSummary = {
  openId: string;
  displayName: string;
  avatarUrl?: string;
  connectionType: "OAUTH" | "PUBLIC_CRAWL";
  scopes: string[];
};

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
};

type VideoListResponse = {
  videos?: TikTokVideo[];
  cursor?: number;
  hasMore?: boolean;
  error?: string;
  code?: string;
  reconnectRequired?: boolean;
};

function compactNumber(value?: number) {
  return new Intl.NumberFormat("vi-VN", { notation: "compact" }).format(
    value || 0,
  );
}

function formatDuration(seconds?: number) {
  const value = Math.max(0, seconds || 0);
  const minutes = Math.floor(value / 60);
  return `${minutes}:${String(value % 60).padStart(2, "0")}`;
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

function PhotoPostPreview({
  imageUrls,
  coverImageUrl,
  alt,
  musicSrc,
  musicLabel,
  musicPlaying,
  onMusicStart,
  onMusicStop,
}: {
  imageUrls?: string[];
  coverImageUrl?: string;
  alt: string;
  musicSrc?: string;
  musicLabel?: string;
  musicPlaying: boolean;
  onMusicStart: () => void;
  onMusicStop: () => void;
}) {
  const t = useTranslations("workspaceTiktok.accountVideosDashboard");
  const images = imageUrls?.length
    ? imageUrls
    : coverImageUrl
      ? [coverImageUrl]
      : [];
  const [index, setIndex] = useState(0);
  const [musicError, setMusicError] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const currentImage = images[Math.min(index, Math.max(images.length - 1, 0))];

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
      {currentImage ? (
        <Image
          src={currentImage}
          alt={alt}
          fill
          unoptimized
          className="object-cover"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-white/70">
          <ImageIcon className="h-12 w-12" />
        </div>
      )}
      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
        <ImageIcon className="h-3.5 w-3.5" />
        {t("photoLabel")}
        {images.length ? ` · ${index + 1}/${images.length}` : ""}
      </span>
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={() =>
              setIndex(
                (current) => (current - 1 + images.length) % images.length,
              )
            }
            aria-label={t("previousImage")}
            className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIndex((current) => (current + 1) % images.length)}
            aria-label={t("nextImage")}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </>
      )}
      {musicSrc && (
        <>
          <audio
            ref={audioRef}
            src={musicSrc}
            preload="none"
            onEnded={onMusicStop}
            onError={() => setMusicError(true)}
          />
          <button
            type="button"
            onClick={toggleMusic}
            className="absolute bottom-3 left-3 right-3 flex min-h-10 items-center gap-2 rounded-xl bg-black/75 px-3 py-2 text-left text-xs font-semibold text-white backdrop-blur transition hover:bg-black/90"
            aria-label={musicPlaying ? t("pauseMusic") : t("playMusic")}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm">
              {musicPlaying ? "Ⅱ" : "♫"}
            </span>
            <span className="min-w-0">
              <span className="block">
                {musicPlaying ? t("pauseMusicLabel") : t("playMusicLabel")}
              </span>
              <span className="block truncate font-normal text-white/70">
                {musicError
                  ? t("musicLoadError")
                  : musicLabel || t("defaultMusicLabel")}
              </span>
            </span>
          </button>
        </>
      )}
    </>
  );
}

type TikTokVideosDashboardProps = {
  account: TikTokAccountSummary;
  initialVideos: {
    videos: TikTokVideo[];
    cursor?: number;
    hasMore: boolean;
  };
  initialError?: string;
  initialReconnectRequired: boolean;
  businessNotice?: string;
};

export function TikTokVideosDashboard({
  account,
  initialVideos,
  initialError,
  initialReconnectRequired,
  businessNotice,
}: TikTokVideosDashboardProps) {
  const isAdmin = useAuth().user?.role === "admin";
  const t = useTranslations("workspaceTiktok.accountVideosDashboard");
  const hasVideoScope = account.scopes.includes("video.list");
  const [videos, setVideos] = useState<TikTokVideo[]>(initialVideos.videos);
  const [cursor, setCursor] = useState<number | undefined>(
    initialVideos.cursor,
  );
  const [hasMore, setHasMore] = useState(initialVideos.hasMore);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);
  const [reconnectRequired, setReconnectRequired] = useState(
    initialReconnectRequired,
  );
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [playbackErrorId, setPlaybackErrorId] = useState<string | null>(null);
  const [playingMusicId, setPlayingMusicId] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useUrlFilterState("q", "", textFilterCodec);

  const loadVideos = useCallback(
    async (nextCursor?: number, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const query = nextCursor === undefined ? "" : `?cursor=${nextCursor}`;
        const payload = await apiFetch<VideoListResponse>(
          `tiktok/accounts/${encodeURIComponent(account.openId)}/videos${query}`,
        );
        setVideos((current) =>
          append
            ? [...current, ...(payload.videos || [])]
            : payload.videos || [],
        );
        setCursor(payload.cursor);
        setHasMore(Boolean(payload.hasMore));
      } catch (caughtError) {
        if (caughtError instanceof ApiError) {
          setReconnectRequired(Boolean(caughtError.body?.reconnectRequired));
        }
        setError(
          caughtError instanceof ApiError || caughtError instanceof Error
            ? caughtError.message
            : t("loadError"),
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [account.openId, t],
  );

  const visibleVideos = useMemo(() => {
    const query = searchValue.trim().toLocaleLowerCase("vi");
    if (!query) return videos;
    return videos.filter((video) =>
      `${video.title || ""} ${video.video_description || ""}`
        .toLocaleLowerCase("vi")
        .includes(query),
    );
  }, [searchValue, videos]);
  const postCount = videos.filter(
    (item) => item.source_type !== "STORY",
  ).length;
  const storyCount = videos.filter(
    (item) => item.source_type === "STORY",
  ).length;

  const synchronizeVideos = async () => {
    setLoading(true);
    setError(null);
    try {
      await apiFetch("tiktok/sync", {
        method: "POST",
        body: JSON.stringify({ openId: account.openId }),
      });
      await loadVideos();
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("syncError"),
      );
      setLoading(false);
    }
  };

  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-videos"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#71819A] dark:text-slate-400"
            >
              <Link href="/" className="hover:text-[#2563EB]">
                {t("breadcrumbHome")}
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <Link
                href="/platforms/connections?platform=tiktok&manage=tiktok"
                className="hover:text-[#2563EB]"
              >
                TikTok
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span className="text-[#465A78] dark:text-slate-300">
                {t("breadcrumbCurrent")}
              </span>
            </nav>
            <div className="flex items-center gap-3">
              {account.avatarUrl ? (
                <Image
                  src={account.avatarUrl}
                  alt=""
                  width={48}
                  height={48}
                  unoptimized
                  className="h-12 w-12 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                  <TikTokIcon className="h-6 w-6" />
                </span>
              )}
              <div>
                <h1 className="text-[28px] font-bold tracking-[-0.04em] text-[#13213A] dark:text-white">
                  {t("title")}
                </h1>
                <p className="text-sm text-[#64748B] dark:text-slate-400">
                  {account.displayName} · {t("postCount", { count: postCount })}
                  {storyCount
                    ? t("activeStoryCount", { count: storyCount })
                    : ""}
                </p>
              </div>
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => void synchronizeVideos()}
              disabled={loading || !hasVideoScope}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3.5 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshIcon
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
              {t("refreshButton")}
            </button>
          )}
        </header>

        {businessNotice && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950/20 dark:text-blue-200"
          >
            {businessNotice}
          </div>
        )}

        {storyCount > 0 && (
          <div className="mb-5 rounded-xl border border-fuchsia-200 bg-fuchsia-50 p-4 text-sm text-fuchsia-800 dark:border-fuchsia-900/60 dark:bg-fuchsia-950/20 dark:text-fuchsia-200">
            {t("storyNotice")}
          </div>
        )}

        {reconnectRequired && (
          <div
            role="alert"
            className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex gap-3">
              <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                {t("reconnectRequiredPrefix")} <code>video.list</code>
                {t("reconnectRequiredSuffix")}
              </span>
            </span>
            <a
              href="/platforms/connections?platform=tiktok&manage=tiktok"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-amber-700 px-4 font-semibold text-white hover:bg-amber-800"
            >
              {t("grantVideoPermission")}
            </a>
          </div>
        )}

        {error && !reconnectRequired && (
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
        ) : visibleVideos.length > 0 ? (
          <>
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleVideos.map((video) => (
                <article
                  key={video.id}
                  className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white shadow-[0_8px_30px_rgba(29,55,99,0.05)] dark:border-slate-800 dark:bg-[#111827]"
                >
                  <div className="relative aspect-[9/14] bg-slate-950">
                    {video.content_type === "PHOTO" ? (
                      <PhotoPostPreview
                        imageUrls={video.image_urls}
                        coverImageUrl={video.cover_image_url}
                        alt={
                          video.title ||
                          video.video_description ||
                          "Bài ảnh TikTok"
                        }
                        musicSrc={
                          video.has_music
                            ? appendAccessToken(`/api/tiktok/accounts/${encodeURIComponent(account.openId)}/videos/${encodeURIComponent(video.id)}/music`)
                            : undefined
                        }
                        musicLabel={[video.music_title, video.music_author]
                          .filter(Boolean)
                          .join(" · ")}
                        musicPlaying={playingMusicId === video.id}
                        onMusicStart={() => setPlayingMusicId(video.id)}
                        onMusicStop={() =>
                          setPlayingMusicId((current) =>
                            current === video.id ? null : current,
                          )
                        }
                      />
                    ) : playingVideoId === video.id &&
                      (account.connectionType === "PUBLIC_CRAWL" ||
                        video.has_media) ? (
                      <video
                        src={appendAccessToken(`/api/tiktok/accounts/${encodeURIComponent(account.openId)}/videos/${encodeURIComponent(video.id)}/media`)}
                        poster={video.cover_image_url}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-contain"
                        onError={() => setPlaybackErrorId(video.id)}
                      />
                    ) : playingVideoId === video.id && video.embed_link ? (
                      <iframe
                        src={video.embed_link}
                        title={video.title || `TikTok video ${video.id}`}
                        allow="encrypted-media; fullscreen"
                        allowFullScreen
                        className="h-full w-full border-0"
                      />
                    ) : video.cover_image_url ? (
                      <Image
                        src={video.cover_image_url}
                        alt={
                          video.title ||
                          video.video_description ||
                          t("defaultVideoAlt")
                        }
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-white/70">
                        <TikTokIcon className="h-12 w-12" />
                      </div>
                    )}
                    {video.content_type !== "PHOTO" &&
                      playingVideoId !== video.id &&
                      (account.connectionType === "PUBLIC_CRAWL" ||
                        video.has_media ||
                        video.embed_link) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPlaybackErrorId(null);
                            setPlayingVideoId(video.id);
                          }}
                          className="absolute inset-0 flex items-center justify-center bg-black/10 transition hover:bg-black/25"
                          aria-label={t("playVideo")}
                        >
                          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur">
                            <PlayIcon className="h-7 w-7" />
                          </span>
                        </button>
                      )}
                    {playbackErrorId === video.id && (
                      <div className="absolute inset-x-3 bottom-12 rounded-lg bg-black/80 px-3 py-2 text-center text-xs text-white">
                        {t("playbackError")}
                      </div>
                    )}
                    <span
                      className={`absolute right-2 top-2 rounded-md px-2 py-1 text-[11px] font-semibold text-white ${video.source_type === "STORY" ? "bg-fuchsia-600/90" : "bg-blue-600/90"}`}
                    >
                      {video.source_type === "STORY"
                        ? t("storyBadge")
                        : t("postBadge")}
                    </span>
                    {video.content_type !== "PHOTO" && (
                      <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">
                        {formatDuration(video.duration)}
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <h2 className="line-clamp-2 text-sm font-semibold text-[#17243D] dark:text-white">
                      {video.title ||
                        video.video_description ||
                        t("untitledContent")}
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
                        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#EEF4FF] text-xs font-semibold text-[#2563EB] hover:bg-[#E0EBFF] dark:bg-blue-500/15 dark:text-blue-300"
                      >
                        <ExternalLinkIcon className="h-4 w-4" />
                        {t("viewOnTikTok")}
                      </a>
                    )}
                    <Link
                      href={`/workspace/tiktok/accounts/${encodeURIComponent(account.openId)}/videos/${encodeURIComponent(video.id)}/comments`}
                      className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#DCE4F1] text-xs font-semibold text-[#415674] hover:bg-[#F4F7FC] dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <CommentIcon className="h-4 w-4" />
                      {t("readComments")}
                    </Link>
                  </div>
                </article>
              ))}
            </section>
            {hasMore && !searchValue.trim() && (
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
                  {loadingMore ? t("loadingMore") : t("loadMoreVideos")}
                </button>
              </div>
            )}
          </>
        ) : !reconnectRequired ? (
          <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CED8E8] bg-white px-6 text-center dark:border-slate-700 dark:bg-[#111827]">
            <TikTokIcon className="mb-3 h-10 w-10 text-[#8290A8]" />
            <h2 className="font-semibold text-[#17243D] dark:text-white">
              {searchValue ? t("emptyTitleSearch") : t("emptyTitleDefault")}
            </h2>
            <p className="mt-1 text-sm text-[#71819A] dark:text-slate-400">
              {account.connectionType === "PUBLIC_CRAWL"
                ? t("emptyDescriptionPublicCrawl")
                : t("emptyDescriptionOauth")}
            </p>
          </div>
        ) : null}
      </main>
    </DashboardShell>
  );
}
