"use client";

import { useLocale, useTranslations } from "next-intl";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  FileText,
  FileSpreadsheet,
  FileArchive,
  File,
  ImageIcon,
  Play,
  ExternalLink,
} from "lucide-react";
import { InboxDialog } from "./zalo-shared-media";
import { zaloUploadMime } from "./zalo-phase-a-state";
import styles from "./zalo-inbox.module.css";

const DocumentPreview = lazy(() => import("./zalo-document-preview"));
export function fileKind(filename: string, t: ReturnType<typeof useTranslations<"inbox.zalo.media">>) {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  if (["xls", "xlsx", "csv"].includes(extension))
    return {
      label: t("spreadsheet"),
      Icon: FileSpreadsheet,
      color: "text-emerald-600 bg-emerald-500/10",
    };
  if (["pdf", "doc", "docx", "txt", "ppt", "pptx"].includes(extension))
    return {
      label: extension.toUpperCase(),
      Icon: FileText,
      color:
        extension === "pdf"
          ? "text-rose-500 bg-rose-500/10"
          : "text-blue-500 bg-blue-500/10",
    };
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(extension))
    return {
      label: t("image"),
      Icon: ImageIcon,
      color: "text-violet-500 bg-violet-500/10",
    };
  if (["mp4", "mov"].includes(extension))
    return { label: "Video", Icon: Play, color: "text-sky-500 bg-sky-500/10" };
  if (extension === "zip")
    return {
      label: t("archive"),
      Icon: FileArchive,
      color: "text-amber-500 bg-amber-500/10",
    };
  return { label: t("file"), Icon: File, color: "text-slate-500 bg-slate-500/10" };
}

export function FileTypeBadge({ filename }: { filename: string }) {
  const t = useTranslations("inbox.zalo.media");
  const { Icon, color } = fileKind(filename, t);
  const extension = filename.split(".").pop()?.toUpperCase() ?? "";
  if (["PDF", "DOC", "DOCX", "XLS", "XLSX", "PPT", "PPTX", "TXT"].includes(extension)) {
    return <span className={styles.documentBadge} data-kind={extension} aria-label={t("fileType", { extension })}><Icon strokeWidth={1.5} aria-hidden="true" /><span>{extension}</span></span>;
  }
  return (
    <span
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${color}`}
    >
      <Icon size={23} strokeWidth={1.6} aria-hidden="true" />
    </span>
  );
}

export function ZaloFilePreview({
  file,
  onClose,
}: {
  file: File;
  onClose: () => void;
}) {
  const t = useTranslations("inbox.zalo.media");
  const locale = useLocale();
  const [url, setUrl] = useState<string | null>(null);
  const mime = zaloUploadMime(file);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- temporary file resource lifecycle
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <InboxDialog presentation="sheet" label={t("filePreview")} onClose={onClose}>
      <div className="mb-4 flex min-w-0 items-center gap-3">
        <FileTypeBadge filename={file.name} />
        <div className="min-w-0">
          <p className="break-words font-semibold [overflow-wrap:anywhere]">
            {file.name}
          </p>
          <p className="mt-1 text-xs text-[#52627A] dark:text-[#A3B1C6]">
            {fileKind(file.name, t).label} ·{" "}
            {(file.size / 1048576).toLocaleString(locale, {
              maximumFractionDigits: 2,
            })}{" "}
            MB · {t("unsent")}
          </p>
        </div>
      </div>
      {url &&
        (mime.startsWith("image/") ? (
          // eslint-disable-next-line @next/next/no-img-element -- local file URL
          <img
            src={url}
            alt={file.name}
            className="mx-auto max-h-[50dvh] max-w-full rounded-xl object-contain"
          />
        ) : mime.startsWith("video/") ? (
          <video
            src={url}
            controls
            playsInline
            className="max-h-[50dvh] w-full rounded-xl bg-black"
          />
        ) : mime === "application/pdf" ? (
          <iframe
            src={url}
            title={t("previewName", { name: file.name })}
            className="h-[45dvh] w-full rounded-xl border border-[#E3E9F3] bg-white dark:border-[rgba(120,160,220,0.16)]"
          />
        ) : (
          <Suspense
            fallback={
              <p role="status" className="p-4 text-sm">
                {t("openingPreview")}
              </p>
            }
          >
            <DocumentPreview file={file} />
          </Suspense>
        ))}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#52627A] dark:text-[#A3B1C6]">
          {t("confirmSend")}
        </p>
        {url && (
          <a
            href={url}
            download={file.name}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-xs text-blue-500"
          >
            <ExternalLink size={14} />
            {t("openOriginal")}
          </a>
        )}
      </div>
    </InboxDialog>
  );
}
