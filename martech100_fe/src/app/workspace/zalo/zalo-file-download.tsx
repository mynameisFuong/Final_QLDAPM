"use client";

import { useTranslations } from "next-intl";

import { useRef, useState } from "react";
import { getToken } from "@/lib/auth-token-store";

export function ZaloFileDownload({
  messageId,
  filename,
  href,
}: {
  messageId: string;
  filename: string;
  /** The file's Zalo CDN url, when the message carries one. */
  href?: string | null;
}) {
  const t = useTranslations("inbox.zalo.media");
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const token = getToken();
      const response = await fetch(
        `/api/zalo/inbox/messages/${encodeURIComponent(messageId)}/file`,
        { cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : undefined },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || t("downloadError"));
      }
      const header = response.headers.get("content-disposition");
      let name = filename;
      const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header ?? "")?.[1];
      if (encoded) {
        try {
          name = decodeURIComponent(encoded);
        } catch {
          /* Preserve original Unicode fallback. */
        }
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = name.replace(/[\x00-\x1f/\\]/g, "_");
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : t("downloadError"),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  // With a CDN url in hand, download straight from it. The proxy below is
  // only for files that have no url yet: it needs a CDN configured on the
  // backend, and answers "CDN tệp chưa được cấu hình" when there is none.
  if (href) {
    return (
      <a
        href={href}
        download={filename}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs underline underline-offset-2"
      >
        {t("download")}
      </a>
    );
  }

  return (
    <span className="block">
      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        className="min-h-11 rounded-lg px-2 text-xs underline underline-offset-2 disabled:opacity-50"
      >
        {busy ? t("loading") : t("download")}
      </button>
      {error && (
        <span
          role="alert"
          className="block max-w-64 break-words text-xs text-red-600 dark:text-red-300"
        >
          {error}
        </span>
      )}
    </span>
  );
}
