"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import { safeMediaUrl } from "./zalo-inbox-state";
import styles from "./zalo-inbox.module.css";
import { FileTypeBadge } from "./zalo-file-preview";
import { ZaloInfoSection } from "./zalo-info-section";

type Bucket = "images" | "videos" | "files";
type SharedItem = {
  messageId: string; zaloMessageId: string; url: string; thumbnail: string | null;
  filename: string | null; timestamp: string; sender: { name: string | null };
};
type SharedPage = Record<Bucket, SharedItem[]> & {
  sourceAccountId: string;
  pagination: { hasMore: boolean; nextCursor: string | null };
};

/** A body portal keeps dialogs outside chat/panel overflow and restores focus. */
export function InboxDialog({ label, onClose, children, presentation = "dialog" }: {
  label: string; onClose: () => void; children: React.ReactNode; presentation?: "dialog" | "sheet";
}) {
  const t = useTranslations("workspaceZalo.sharedMedia");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const [viewport, setViewport] = useState<{top: number; height: number} | null>(null);
  useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const updateViewport = () => setViewport({top:window.visualViewport?.offsetTop ?? 0,height:window.visualViewport?.height ?? window.innerHeight});
    updateViewport();
    window.visualViewport?.addEventListener("resize",updateViewport);
    window.visualViewport?.addEventListener("scroll",updateViewport);
    window.addEventListener("resize",updateViewport);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), video[controls], [tabindex="0"]');
      if (!nodes?.length) return;
      const first = nodes[0]; const last = nodes[nodes.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); window.visualViewport?.removeEventListener("resize",updateViewport); window.visualViewport?.removeEventListener("scroll",updateViewport); window.removeEventListener("resize",updateViewport); document.body.style.overflow = previousOverflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return createPortal(
    <div className={`fixed inset-x-0 top-0 z-[100] flex h-dvh bg-black/45 ${presentation === "sheet" ? "items-end justify-center p-2 pb-[max(8px,env(safe-area-inset-bottom))]" : "items-center justify-center p-4"}`} style={viewport ? {top:viewport.top,height:viewport.height} : undefined} onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        onClick={(event) => event.stopPropagation()}
        style={viewport ? {maxHeight:Math.max(100,viewport.height - 32)} : undefined}
        className={`${styles.popover} max-h-[90dvh] w-full max-w-3xl overflow-auto overscroll-contain p-4`}>
        <div className="mb-3 flex items-center justify-between gap-3"><h3 className="font-semibold">{label}</h3>
          <button type="button" aria-label={t("closePopupAria")} onClick={onClose} className="rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800">✕</button></div>
        {children}
      </div>
    </div>, document.body,
  );
}

export function ZaloSharedMedia({ conversationId, accountId, readOnly, onJump, initialBucket = "images" }: {
  conversationId: string; accountId: string; readOnly: boolean;
  onJump: (messageId: string) => void;
  initialBucket?: Bucket;
}) {
  const t = useTranslations("workspaceZalo.sharedMedia");
  const [bucket, setBucket] = useState<Bucket>(initialBucket);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<SharedPage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<SharedItem | null>(null);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ type: bucket, limit: "24" });
    if (cursor) params.set("cursor", cursor);
    apiFetch<SharedPage>(`inbox/zalo/conversations/${encodeURIComponent(conversationId)}/shared?${params}`, { signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted) return;
        if (page.sourceAccountId !== accountId) throw new Error(t("accountMismatch"));
        setPages((current) => cursor ? [...current, page] : [page]);
      })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : t("loadError")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [conversationId, accountId, bucket, cursor, readOnly, retry, t]);
  const items = [...new Map(pages.flatMap((page) => page[bucket]).map((item) => [`${item.messageId}:${item.url}`, item])).values()]
    .filter((item) => `${item.filename ?? ""} ${item.sender.name ?? ""}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  const pagination = pages.at(-1)?.pagination;
  const bucketLabels: Record<Bucket, string> = {
    images: t("tabImages"),
    videos: t("tabVideos"),
    files: t("tabFiles"),
  };
  return <ZaloInfoSection title={initialBucket === "files" ? t("tabFiles") : t("sharedContentTitle")}>
    {readOnly ? <p className="text-xs text-slate-500">{t("readOnlyNotice")}</p> : <>
      <div className="flex gap-1" role="tablist" aria-label={t("contentTypeAria")}>
        {(initialBucket === "files" ? [] : ["images", "videos"] as const).map((type) =>
          <button key={type} type="button" role="tab" aria-selected={bucket === type} className={`flex-1 rounded-lg p-2 text-xs ${bucket === type ? "bg-blue-100 text-blue-700" : "bg-slate-100 dark:bg-slate-800"}`}
            onClick={() => { if (bucket === type) return; setBucket(type); setPages([]); setCursor(null); setLoading(true); setError(null); setPreview(null); }}>{bucketLabels[type]}</button>)}
      </div>
      <input aria-label={t("searchAria")} placeholder={t("searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} className="my-3 w-full rounded-lg border border-slate-200 px-2 py-2 text-xs dark:border-slate-700" />
      {error && <div role="alert" className="mb-2 text-xs text-red-600">{error} <button type="button" onClick={() => { setError(null); setLoading(true); setRetry((value) => value + 1); }}>{t("retry")}</button></div>}
      <div className={bucket === "files" ? "space-y-1" : styles.sharedGrid}>
        {items.map((item) => {
          const url = safeMediaUrl(item.url); const thumb = safeMediaUrl(item.thumbnail);
          return <div key={`${item.messageId}:${item.url}`} className={bucket === "files" ? styles.sharedFile : styles.sharedTile}>
            {bucket === "files" ? url ? <a href={url} target="_blank" rel="noopener noreferrer" download><FileTypeBadge filename={item.filename ?? "File"} /><span className="min-w-0"><strong className="line-clamp-2 break-words text-xs">{item.filename ?? "File"}</strong><time className="mt-1 block text-[10px] text-slate-400" dateTime={item.timestamp}>{new Date(item.timestamp).toLocaleDateString("vi-VN")}</time></span></a> : <p className="p-2 text-xs">{t("fileUrlUnavailable")}</p> :
              <button type="button" disabled={!url} aria-label={`Xem ${item.filename ?? (bucket === "images" ? "ảnh" : "video")}`} className="block w-full" onClick={() => { setPreviewError(false); setPreview(item); }}>
                {thumb || (bucket === "images" && url) ?
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated API supplies remote media URLs
                  <img src={thumb ?? url!} alt={item.filename ?? t("sharedContentAlt")} loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} className="h-24 w-full object-cover" /> : null}
                <span className="block truncate p-2 text-xs">{bucket === "videos" ? "▶ " : ""}{item.filename ?? t("viewContentFallback")}</span>
              </button>}
            <button type="button" onClick={() => onJump(item.messageId)} className="w-full border-t border-slate-200 p-2 text-[10px] text-blue-600 dark:border-slate-700">{t("goToOriginalMessage")}</button>
          </div>;
        })}
      </div>
      {loading && <p role="status" className="py-3 text-xs text-slate-500">{t("loadingContent")}</p>}
      {!loading && !error && !items.length && <p className="py-3 text-xs text-slate-500">{t("noMatchingContent")}</p>}
      {pagination?.hasMore && pagination.nextCursor && <button type="button" disabled={loading} className="mt-3 w-full rounded-lg bg-slate-100 p-2 text-xs dark:bg-slate-800" onClick={() => { setError(null); setLoading(true); setCursor(pagination.nextCursor); }}>{t("loadMore")}</button>}
    </>}
    {preview && <InboxDialog label={preview.filename ?? t("viewContentFallback")} onClose={() => setPreview(null)}>
      {previewError ? <p role="alert">{t("mediaExpiredOrError")}</p> : bucket === "videos" ?
        <video src={safeMediaUrl(preview.url) ?? undefined} controls autoPlay onError={() => setPreviewError(true)} className="max-h-[70dvh] w-full" /> :
        // eslint-disable-next-line @next/next/no-img-element -- full-size backend media preview
        <img src={safeMediaUrl(preview.url) ?? undefined} alt={preview.filename ?? t("imageAltFallback")} onError={() => setPreviewError(true)} referrerPolicy="no-referrer" className="max-h-[70dvh] w-full object-contain" />}
    </InboxDialog>}
  </ZaloInfoSection>;
}
