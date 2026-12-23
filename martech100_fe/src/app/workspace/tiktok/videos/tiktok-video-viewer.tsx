"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
  ChevronDownIcon,
  CloseIcon,
  CommentIcon,
  ExternalLinkIcon,
  ImageIcon,
  LikeIcon,
  PlayIcon,
  ShareIcon,
  TikTokIcon,
} from "@/app/workspace/components/icons";
import type { TikTokAccount } from "@/lib/tiktok-account-store";
import { appendAccessToken } from "@/lib/auth-token-store";
import { apiFetch, ApiError } from "@/lib/api-client";

export type ViewerTikTokVideo = {
  id: string;
  title?: string;
  video_description?: string;
  cover_image_url?: string;
  embed_link?: string;
  has_media?: boolean;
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

type StoredComment = {
  commentId: string;
  parentCommentId: string | null;
  text: string;
  username: string | null;
  displayName: string | null;
  createdAt: string | null;
  likes: number | null;
  replies: number | null;
};

type CommentResponse = {
  comments: StoredComment[];
  storedCount: number;
  providerCommentCount: number | null;
  cursor: number | null;
  hasMore: boolean;
};

const compact = (value?: number | null) => new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value || 0);
const artworkSrc = (video: ViewerTikTokVideo, index?: number) => {
  const path = `/api/tiktok/accounts/${encodeURIComponent(video.account.openId)}/videos/${encodeURIComponent(video.id)}/artwork`;
  return appendAccessToken(index === undefined ? path : `${path}?index=${index}`);
};
const mediaSrc = (video: ViewerTikTokVideo) =>
  appendAccessToken(`/api/tiktok/accounts/${encodeURIComponent(video.account.openId)}/videos/${encodeURIComponent(video.id)}/media`);

function formatCommentDate(raw: string | null, unknownLabel: string) {
  if (!raw) return unknownLabel;
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(raw));
}

function CommentPanel({ video, onClose }: { video: ViewerTikTokVideo; onClose: () => void }) {
  const t = useTranslations("workspaceTiktok.videoViewer");
  const [data, setData] = useState<CommentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const path = `tiktok/accounts/${encodeURIComponent(video.account.openId)}/videos/${encodeURIComponent(video.id)}/comments`;

  useEffect(() => {
    const controller = new AbortController();
    const loadAndSync = async () => {
      setError(null);
      try {
        const storedPayload = await apiFetch<CommentResponse>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setData(storedPayload);

        const reportedCount = storedPayload.providerCommentCount ?? video.comment_count ?? 0;
        if (controller.signal.aborted || reportedCount <= 0 || storedPayload.storedCount >= reportedCount) return;

        if (!controller.signal.aborted) setSyncing(true);
        await apiFetch(`${path}/sync-public`, { method: "POST", signal: controller.signal });

        const refreshedPayload = await apiFetch<CommentResponse>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setData(refreshedPayload);
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("loadCommentsError"));
        }
      } finally {
        if (!controller.signal.aborted) setSyncing(false);
      }
    };
    setData(null);
    setSyncing(false);
    void loadAndSync();
    return () => controller.abort();
  }, [path, video.comment_count, t]);

  async function loadMore() {
    if (!data?.hasMore || data.cursor === null) return;
    setLoadingMore(true);
    try {
      const payload = await apiFetch<CommentResponse>(`${path}?cursor=${data.cursor}`);
      setData((current) => current ? { ...payload, comments: [...current.comments, ...payload.comments] } : payload);
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t("loadMoreError"));
    } finally {
      setLoadingMore(false);
    }
  }

  const comments = data?.comments.filter((comment) => !comment.parentCommentId) ?? [];
  const count = data?.providerCommentCount ?? data?.storedCount ?? video.comment_count ?? 0;

  return (
    <aside className="flex min-h-0 flex-col border-t border-white/10 bg-[#08090d] text-white lg:border-l lg:border-t-0">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-5">
        <h2 className="text-lg font-bold">{t("commentsTitle")} <span className="font-normal text-white/55">{compact(count)}</span></h2>
        <button type="button" onClick={onClose} aria-label={t("closeViewer")} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><CloseIcon className="h-5 w-5" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
        {!data && !error && <div className="space-y-5 py-3">{Array.from({ length: 5 }, (_, index) => <div key={index} className="flex animate-pulse gap-3"><span className="h-10 w-10 shrink-0 rounded-full bg-white/10" /><span className="h-16 flex-1 rounded-xl bg-white/10" /></div>)}</div>}
        {syncing && data && <p className="my-3 rounded-xl border border-blue-400/20 bg-blue-400/10 px-3 py-2 text-center text-xs font-medium text-blue-200">{t("syncingNotice")}</p>}
        {error && <p className="my-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
        {data && comments.length === 0 && !syncing && <div className="flex min-h-52 flex-col items-center justify-center text-center text-white/50"><CommentIcon className="mb-3 h-8 w-8" /><p>{error ? t("noCommentsLoaded") : t("noComments")}</p></div>}
        <div className="divide-y divide-white/10">
          {comments.map((comment) => {
            const name = comment.displayName || comment.username || t("defaultUserName");
            return <article key={comment.commentId} className="flex gap-3 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-fuchsia-600 text-sm font-bold">{name.trim().slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <strong className="text-sm">{name}</strong>
                {comment.username && <span className="ml-2 text-xs text-white/40">@{comment.username}</span>}
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-white/85">{comment.text}</p>
                <div className="mt-2 flex items-center gap-4 text-xs text-white/40"><span>{formatCommentDate(comment.createdAt, t("unknownDate"))}</span><span>{t("likesCount", { count: compact(comment.likes) })}</span>{(comment.replies ?? 0) > 0 && <span>{t("repliesCount", { count: comment.replies ?? 0 })}</span>}</div>
              </div>
            </article>;
          })}
        </div>
        {data?.hasMore && <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="my-4 h-10 w-full rounded-xl border border-white/15 text-sm font-semibold text-white/75 hover:bg-white/5 disabled:opacity-50">{loadingMore ? t("loadingMore") : t("loadMoreComments")}</button>}
      </div>
      <footer className="shrink-0 border-t border-white/10 p-4">
        <Link href={`/workspace/tiktok/comments?${new URLSearchParams({ channel: video.account.openId, video: video.id })}`} className="flex h-11 items-center justify-center gap-2 rounded-full bg-white/10 text-sm font-semibold hover:bg-white/15"><CommentIcon className="h-4 w-4" />{t("manageComments")}</Link>
      </footer>
    </aside>
  );
}

function ViewerMedia({ video }: { video: ViewerTikTokVideo }) {
  const t = useTranslations("workspaceTiktok.videoViewer");
  const [imageIndex, setImageIndex] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const imageCount = video.image_urls?.length || (video.cover_image_url ? 1 : 0);
  const title = video.title || video.video_description || t("defaultTitle");

  if (video.content_type === "PHOTO") {
    return <div className="relative h-full w-full">
      {imageCount ? <Image src={artworkSrc(video, video.image_urls?.length ? imageIndex : undefined)} alt={title} fill unoptimized className="object-contain" /> : <div className="flex h-full items-center justify-center"><ImageIcon className="h-16 w-16 text-white/40" /></div>}
      {imageCount > 1 && <div className="absolute inset-x-0 bottom-5 flex items-center justify-center gap-2">{Array.from({ length: imageCount }, (_, index) => <button key={index} type="button" aria-label={t("viewImage", { index: index + 1 })} onClick={() => setImageIndex(index)} className={`h-2 rounded-full transition-[width,background-color] ${index === imageIndex ? "w-6 bg-white" : "w-2 bg-white/45"}`} />)}</div>}
    </div>;
  }
  if (mediaError && video.embed_link) return <iframe src={video.embed_link} title={title} allow="encrypted-media; fullscreen" allowFullScreen className="h-full w-full border-0" />;
  if (mediaError) return <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white/60"><TikTokIcon className="h-14 w-14" /><p>{t("playbackError")}</p>{video.share_url && <a href={video.share_url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-blue-400 hover:underline">{t("openOnTikTok")}</a>}</div>;
  return <video key={`${video.account.openId}:${video.id}`} src={mediaSrc(video)} poster={artworkSrc(video)} controls autoPlay playsInline preload="auto" onError={() => setMediaError(true)} className="h-full w-full object-contain" />;
}

export function TikTokVideoViewer({
  video,
  position,
  total,
  canPrevious,
  canNext,
  onPrevious,
  onNext,
  onClose,
}: {
  video: ViewerTikTokVideo;
  position: number;
  total: number;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("workspaceTiktok.videoViewer");
  const wheelAt = useRef(0);
  const touchStart = useRef<number | null>(null);
  const title = video.title || video.video_description || t("defaultTitle");

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if ((event.key === "ArrowDown" || event.key === "ArrowRight") && canNext) onNext();
      if ((event.key === "ArrowUp" || event.key === "ArrowLeft") && canPrevious) onPrevious();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [canNext, canPrevious, onClose, onNext, onPrevious]);

  const onWheel = (event: React.WheelEvent) => {
    if (Math.abs(event.deltaY) < 24 || Date.now() - wheelAt.current < 650) return;
    wheelAt.current = Date.now();
    if (event.deltaY > 0 && canNext) onNext();
    if (event.deltaY < 0 && canPrevious) onPrevious();
  };
  const finishTouch = (clientY: number) => {
    if (touchStart.current === null) return;
    const delta = touchStart.current - clientY;
    touchStart.current = null;
    if (delta > 55 && canNext) onNext();
    if (delta < -55 && canPrevious) onPrevious();
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t("watching", { title })} className="fixed inset-0 z-[100] bg-black">
      <div className="grid h-full min-h-0 grid-rows-[minmax(58vh,1fr)_minmax(280px,42vh)] lg:grid-cols-[minmax(0,1fr)_430px] lg:grid-rows-1">
        <section onWheel={onWheel} onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientY ?? null; }} onTouchEnd={(event) => finishTouch(event.changedTouches[0]?.clientY ?? 0)} className="relative min-h-0 overflow-hidden bg-black">
          <div className="absolute left-4 top-4 z-20 flex items-center gap-2 rounded-full bg-black/55 px-3 py-2 text-xs font-semibold text-white/80 backdrop-blur"><TikTokIcon className="h-4 w-4" />{position}/{total}</div>
          <div className="absolute inset-0"><ViewerMedia video={video} /></div>
          <div className="pointer-events-none absolute inset-x-0 bottom-12 bg-gradient-to-t from-black/85 via-black/25 to-transparent px-5 pb-4 pt-20 text-white">
            <div className="flex items-end justify-between gap-5">
              <div className="min-w-0 max-w-2xl"><p className="font-bold">@{video.account.publicUsername || video.account.displayName}</p><p className="mt-1 line-clamp-2 text-sm text-white/85">{title}</p></div>
              <div className="flex shrink-0 gap-4 text-center text-xs"><span><PlayIcon className="mx-auto mb-1 h-5 w-5" />{compact(video.view_count)}</span><span><LikeIcon className="mx-auto mb-1 h-5 w-5" />{compact(video.like_count)}</span><span><CommentIcon className="mx-auto mb-1 h-5 w-5" />{compact(video.comment_count)}</span><span><ShareIcon className="mx-auto mb-1 h-5 w-5" />{compact(video.share_count)}</span></div>
            </div>
          </div>
          <div className="absolute right-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-3">
            <button type="button" disabled={!canPrevious} onClick={onPrevious} aria-label={t("previousContent")} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20 disabled:opacity-25"><ChevronDownIcon className="h-6 w-6 rotate-180" /></button>
            <button type="button" disabled={!canNext} onClick={onNext} aria-label={t("nextContent")} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20 disabled:opacity-25"><ChevronDownIcon className="h-6 w-6" /></button>
          </div>
          {video.share_url && <a href={video.share_url} target="_blank" rel="noreferrer" className="absolute right-4 top-4 z-20 flex h-10 items-center gap-2 rounded-full bg-black/55 px-4 text-xs font-semibold text-white backdrop-blur hover:bg-black/75"><ExternalLinkIcon className="h-4 w-4" />TikTok</a>}
        </section>
        <CommentPanel video={video} onClose={onClose} />
      </div>
    </div>,
    document.body,
  );
}
