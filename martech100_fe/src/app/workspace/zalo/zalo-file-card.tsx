"use client";

import { useState } from "react";
import { ArrowUpRight, Clock3, Check } from "lucide-react";
import { FileTypeBadge, fileKind } from "./zalo-file-preview";
import { ZaloFileDownload } from "./zalo-file-download";
import styles from "./zalo-inbox.module.css";

/** Types a browser renders on its own, once the download header is gone. */
const VIEWABLE = /\.(pdf|txt|jpe?g|png|gif|webp|svg)$/i;
/** Office types no browser renders — Google's viewer fetches the url itself. */
const OFFICE = /\.(docx?|xlsx?|pptx?|csv)$/i;

/**
 * Opens a file for *viewing*. Zalo's CDN sends every attachment as
 * `Content-Disposition: attachment`, so a plain link downloads it; fetching
 * the bytes (the CDN allows cross-origin reads) and opening them as a blob
 * drops that header and lets the browser show the PDF instead. The blank tab
 * is opened on the click itself so the popup blocker lets it through, and
 * any fetch failure just falls back to the raw link.
 */
function OpenFileLink({ href, filename }: { href: string; filename: string }) {
  const [busy, setBusy] = useState(false);
  const className =
    "inline-flex min-h-11 items-center gap-1.5 text-xs text-blue-500 hover:text-blue-400";

  // Word/Excel/CSV go through Google's viewer, which reads the file from the
  // CDN link itself; everything non-viewable just opens as a plain link.
  if (!VIEWABLE.test(filename)) {
    const target = OFFICE.test(filename)
      ? `https://docs.google.com/gview?url=${encodeURIComponent(href)}&embedded=true`
      : href;
    return (
      <a href={target} target="_blank" rel="noopener noreferrer" className={className}>
        Mở
        <ArrowUpRight size={13} />
      </a>
    );
  }

  const view = async () => {
    const tab = window.open("", "_blank");
    setBusy(true);
    try {
      const response = await fetch(href, { referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error(String(response.status));
      const url = URL.createObjectURL(await response.blob());
      if (tab) tab.location.href = url;
      else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch {
      if (tab) tab.location.href = href;
      else window.open(href, "_blank");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" disabled={busy} onClick={() => void view()} className={`${className} disabled:opacity-60`}>
      {busy ? "Đang mở…" : "Mở"}
      <ArrowUpRight size={13} />
    </button>
  );
}

export function ZaloFileCard({
  filename,
  size,
  href,
  messageId,
  confirmed,
  readOnly = false,
}: {
  filename: string;
  size?: string | null;
  href?: string | null;
  messageId: string;
  confirmed: boolean;
  readOnly?: boolean;
}) {
  return (
    <span className={`${styles.fileCard} mt-1 block min-w-0 overflow-hidden border text-[#17243D] dark:text-slate-100`}>
      <span className="flex items-center gap-3 p-3">
        <FileTypeBadge filename={filename} />
        <span className="min-w-0 flex-1">
          <span
            title={filename}
            className="block break-words text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]"
          >
            {filename}
          </span>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            {fileKind(filename).label}
            {size ? ` · ${size}` : ""}
          </span>
        </span>
      </span>
      <span className="flex flex-wrap items-center justify-between gap-x-3 border-t border-slate-100 bg-slate-50/80 px-3 text-[11px] dark:border-slate-700/60 dark:bg-slate-950/20">
        <span className="inline-flex min-h-10 items-center gap-1.5 text-slate-500 dark:text-slate-400">
          {confirmed ? (
            <Check size={12} className="text-emerald-500" />
          ) : (
            <Clock3 size={12} />
          )}
          {confirmed ? "Tệp đính kèm" : "Đang chờ liên kết tệp"}
        </span>
        {href && (
          <span className="flex items-center gap-2">
            <OpenFileLink href={href} filename={filename} />
            {!readOnly && (
              <ZaloFileDownload messageId={messageId} filename={filename} href={href} />
            )}
          </span>
        )}
      </span>
    </span>
  );
}
