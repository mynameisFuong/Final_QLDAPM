"use client";

import { useTranslations } from "next-intl";

import { useEffect, useState } from "react";
import { FilePlus2, Paperclip, ChevronUp, X, Send } from "lucide-react";
import { FileTypeBadge, ZaloFilePreview } from "./zalo-file-preview";
import { InboxDialog } from "./zalo-shared-media";
import type { QueuedZaloFile } from "./zalo-phase-a-state";

function Preview({ file, onOpen }: { file: File; onOpen: () => void }) {
  const tz = useTranslations("inbox.zaloTools");
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/"))
      return;
    const next = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- local file preview URL lifecycle
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url)
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={tz("preview", { value1: file.name })}
        className="rounded-xl focus-visible:outline-2 focus-visible:outline-blue-500"
      >
        <FileTypeBadge filename={file.name} />
      </button>
    );
  if (file.type.startsWith("video/"))
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={tz("preview", { value1: file.name })}
      >
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          className="h-14 w-14 shrink-0 rounded-lg object-cover"
        />
      </button>
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={tz("preview", { value1: file.name })}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- revocable local preview */}
      <img
        src={url}
        alt={file.name}
        className="h-16 w-16 shrink-0 rounded-lg object-cover"
      />
    </button>
  );
}

export function ZaloFileQueue({
  entries,
  maxFiles,
  busy,
  connected,
  onRemove,
  onRetry,
  onCheck,
  onSend,
  onAdd,
}: {
  entries: QueuedZaloFile[];
  maxFiles: number;
  busy: boolean;
  connected: boolean;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onCheck: (id: string) => void;
  onSend: () => void;
  onAdd: () => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<File | null>(null);
  const newestId = entries.at(-1)?.id;
  useEffect(() => {
    if (newestId && window.matchMedia("(max-width: 639px)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- open the mobile review sheet for newly selected files
      setExpanded(true);
    }
  }, [newestId]);
  if (!entries.length) return null;
  const pending = entries.filter((entry) => entry.status === "pending");
  const total = pending.reduce((sum, entry) => sum + entry.file.size, 0);
  const list = (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <strong className="inline-flex items-center gap-2">
          <Paperclip size={14} />
          {entries.length} {tz("files")}{" "}
          {entries.filter((entry) => entry.status === "success").length} {tz("sent")}</strong>
        <button
          type="button"
          disabled={
            busy ||
            entries.filter((entry) => entry.status !== "success").length >=
              maxFiles
          }
          onClick={onAdd}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-blue-500 disabled:opacity-40"
        >
          <FilePlus2 size={15} />{tz("addFiles")}</button>
      </div>
      <ul className="max-h-[min(42dvh,320px)] space-y-2 overflow-y-auto overscroll-contain">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="flex items-center gap-2 rounded-lg bg-white/80 p-2 text-xs dark:bg-[#111F35]"
          >
            <Preview file={entry.file} onOpen={() => setPreview(entry.file)} />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setPreview(entry.file)}
                title={entry.file.name}
                className="break-words text-left font-medium hover:text-blue-500 [overflow-wrap:anywhere]"
              >
                {entry.file.name}
              </button>
              <p className="mt-0.5 text-[#52627A] dark:text-[#A3B1C6]">
                {(entry.file.size / 1048576).toLocaleString("vi-VN", {
                  maximumFractionDigits: 2,
                })}{" "}
                MB
              </p>
              <p
                role="status"
                className={`mt-0.5 ${entry.status === "failed" || entry.status === "uncertain" ? "text-red-600 dark:text-red-300" : entry.status === "success" ? "text-emerald-600 dark:text-emerald-400" : "text-[#52627A] dark:text-[#A3B1C6]"}`}
              >
                {entry.error ?? tz(`fileStatus.${entry.status}`)}
              </p>
              {entry.status === "failed" && entry.retryable && (
                <button
                  type="button"
                  disabled={busy || !connected}
                  onClick={() => onRetry(entry.id)}
                  className="min-h-11 rounded px-2 text-blue-600 disabled:opacity-40"
                >{tz("confirmFileRetry")}</button>
              )}
              {entry.status === "uncertain" && entry.requestId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCheck(entry.id)}
                  className="min-h-11 rounded px-2 text-blue-600 disabled:opacity-40"
                >{tz("checkStatus")}</button>
              )}
            </div>
            <button
              type="button"
              disabled={
                busy ||
                entry.status === "sending" ||
                entry.status === "uploading"
              }
              onClick={() => onRemove(entry.id)}
              aria-label={tz("remove", { value1: entry.file.name })}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[#52627A] hover:bg-[#F4F7FC] disabled:opacity-40 dark:text-[#A3B1C6] dark:hover:bg-[#111F35]"
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy || !connected || !pending.length}
        onClick={onSend}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white shadow-lg shadow-blue-600/15 transition hover:bg-blue-500 disabled:opacity-40"
      >
        <Send size={15} />
        {busy
          ? tz("processing")
          : tz("sendAllFilesMb", { value1: pending.length, value2: (total / 1048576).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) })}
      </button>
      <p className="mt-2 text-center text-[11px] text-[#8290A8] dark:text-[#6B7A91]">{tz("filesAreSentWhenYouSelectSendAll")}</p>
    </>
  );
  return (
    <section
      aria-label={tz("previewQueuedFiles")}
      className="mb-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-2 dark:border-blue-500/20 dark:bg-blue-500/5"
    >
      <button
        type="button"
        onClick={() => setExpanded(true)}
        aria-haspopup="dialog"
        className="flex min-h-12 w-full items-center gap-2 px-2 text-left text-sm sm:hidden"
      >
        <Paperclip size={17} className="text-blue-500" />
        <span className="min-w-0 flex-1">
          {entries.length} {tz("filesPreviewAndConfirm")}</span>
        <ChevronUp size={17} />
      </button>
      <div className="hidden sm:block">{list}</div>
      {expanded && (
        <InboxDialog
          presentation="sheet"
          label={tz("queuedFiles")}
          onClose={() => setExpanded(false)}
        >
          {list}
        </InboxDialog>
      )}
      {preview && (
        <ZaloFilePreview
          key={`${preview.name}:${preview.lastModified}`}
          file={preview}
          onClose={() => setPreview(null)}
        />
      )}
    </section>
  );
}
