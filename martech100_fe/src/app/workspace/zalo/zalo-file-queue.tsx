"use client";

import { useEffect, useState } from "react";
import { FilePlus2, Paperclip, ChevronUp, X, Send } from "lucide-react";
import { FileTypeBadge, ZaloFilePreview } from "./zalo-file-preview";
import { InboxDialog } from "./zalo-shared-media";
import type { QueuedZaloFile } from "./zalo-phase-a-state";

function Preview({ file, onOpen }: { file: File; onOpen: () => void }) {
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
        aria-label={`Xem trước ${file.name}`}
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
        aria-label={`Xem trước ${file.name}`}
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
      aria-label={`Xem trước ${file.name}`}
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

const labels = {
  pending: "Chờ xác nhận",
  uploading: "Đang tải tệp lên",
  sending: "Đang gửi đến Zalo…",
  success: "Zalo đã xác nhận",
  failed: "Gửi thất bại",
  uncertain: "Chưa xác nhận · Không tự gửi lại",
};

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
          {entries.length} tệp ·{" "}
          {entries.filter((entry) => entry.status === "success").length} đã gửi
        </strong>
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
          <FilePlus2 size={15} />
          Thêm tệp
        </button>
      </div>
      <ul className="max-h-[min(42dvh,320px)] space-y-2 overflow-y-auto overscroll-contain">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="flex items-center gap-2 rounded-lg bg-white/80 p-2 text-xs dark:bg-slate-800"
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
              <p className="mt-0.5 text-slate-500">
                {(entry.file.size / 1048576).toLocaleString("vi-VN", {
                  maximumFractionDigits: 2,
                })}{" "}
                MB
              </p>
              <p
                role="status"
                className={`mt-0.5 ${entry.status === "failed" || entry.status === "uncertain" ? "text-red-600 dark:text-red-300" : entry.status === "success" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}
              >
                {entry.error ?? labels[entry.status]}
              </p>
              {entry.status === "failed" && entry.retryable && (
                <button
                  type="button"
                  disabled={busy || !connected}
                  onClick={() => onRetry(entry.id)}
                  className="min-h-11 rounded px-2 text-blue-600 disabled:opacity-40"
                >
                  Xác nhận gửi lại tệp
                </button>
              )}
              {entry.status === "uncertain" && entry.requestId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCheck(entry.id)}
                  className="min-h-11 rounded px-2 text-blue-600 disabled:opacity-40"
                >
                  Kiểm tra trạng thái
                </button>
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
              aria-label={`Bỏ ${entry.file.name}`}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40"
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
          ? "Đang xử lý…"
          : `Gửi tất cả ${pending.length} tệp · ${(total / 1048576).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} MB`}
      </button>
      <p className="mt-2 text-center text-[11px] text-slate-500">
        Tệp chỉ được gửi sau khi bạn bấm Gửi tất cả.
      </p>
    </>
  );
  return (
    <section
      aria-label="Xem trước tệp chờ gửi"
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
          {entries.length} tệp · Xem trước và xác nhận
        </span>
        <ChevronUp size={17} />
      </button>
      <div className="hidden sm:block">{list}</div>
      {expanded && (
        <InboxDialog
          presentation="sheet"
          label="Tệp chờ gửi"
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
