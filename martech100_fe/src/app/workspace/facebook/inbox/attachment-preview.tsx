"use client";

import { useTranslations } from "next-intl";
import { CloseIcon, PaperclipIcon } from "@/app/workspace/components/icons";
import { AttachmentTypeIcon } from "./attachment-icon";
import { formatFileSize } from "./attachment-utils";

/**
 * The staged attachment shown above the composer, shared by both inboxes
 * (Zalo's composer only ever stages one file — see `AttachmentPreviewList`
 * below for the Facebook composer's multi-file version).
 *
 * An image renders at a size you can actually recognise: a pasted screenshot
 * has no meaningful filename, so the picture is the only way to confirm what
 * is about to be sent. Everything else stays a compact filename chip, since
 * there is nothing to look at.
 */
export function AttachmentPreview({
  file,
  previewUrl,
  onRemove,
}: {
  file: File;
  previewUrl: string | null;
  onRemove: () => void;
}) {
  const t = useTranslations("inbox.attachmentPreview");
  const removeButton = (
    <button
      type="button"
      onClick={onRemove}
      aria-label={t("removeAttachment")}
      className="shrink-0 rounded p-0.5 text-[#8290A8] transition hover:bg-[#E8EDF5] dark:hover:bg-white/10"
    >
      <CloseIcon className="h-3.5 w-3.5" />
    </button>
  );

  if (previewUrl) {
    return (
      <div className="mb-2 inline-flex max-w-full flex-col gap-1.5 rounded-xl border border-[#DCE4F0] bg-[#F7F9FE] p-2 dark:border-slate-700 dark:bg-slate-900">
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, dimensions unknown */}
        <img
          src={previewUrl}
          alt={file.name}
          className="max-h-[180px] w-auto max-w-full rounded-lg object-contain"
        />
        <div className="flex items-center gap-2 text-[12px]">
          <span className="min-w-0 flex-1 truncate text-[#354B6B] dark:text-slate-200">
            {file.name}
          </span>
          <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-[#B8C7DC]">
            {formatFileSize(file.size)}
          </span>
          {removeButton}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg border border-[#DCE4F0] bg-[#F7F9FE] px-2.5 py-1.5 text-[12px] dark:border-slate-700 dark:bg-slate-900">
      <PaperclipIcon className="h-3.5 w-3.5 shrink-0 text-[#52627A] dark:text-slate-400" />
      <span className="min-w-0 flex-1 truncate text-[#354B6B] dark:text-slate-200">
        {file.name}
      </span>
      <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-[#B8C7DC]">
        {formatFileSize(file.size)}
      </span>
      {removeButton}
    </div>
  );
}

/**
 * Several staged attachments shown above the Facebook composer — the only
 * one of the two inboxes that sends more than one file per message.
 */
export function AttachmentPreviewList({
  files,
  previewUrls,
  onRemove,
}: {
  files: File[];
  /** Object URL per file (index-aligned), or null for a non-image file. */
  previewUrls: Array<string | null>;
  onRemove: (index: number) => void;
}) {
  const t = useTranslations("inbox.attachmentPreview");

  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {files.map((file, index) => {
        const previewUrl = previewUrls[index] ?? null;
        const removeButton = (
          <button
            type="button"
            onClick={() => onRemove(index)}
            aria-label={t("removeAttachmentNamed", { name: file.name })}
            className="shrink-0 rounded p-0.5 text-[#8290A8] transition hover:bg-[#E8EDF5] dark:hover:bg-white/10"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        );

        if (previewUrl) {
          return (
            <div
              key={`${file.name}-${index}`}
              className="inline-flex max-w-full flex-col gap-1.5 rounded-xl border border-[#DCE4F0] bg-[#F7F9FE] p-2 dark:border-slate-700 dark:bg-slate-900"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, dimensions unknown */}
              <img
                src={previewUrl}
                alt={file.name}
                className="max-h-[140px] w-auto max-w-full rounded-lg object-contain"
              />
              <div className="flex items-center gap-2 text-[12px]">
                <span className="min-w-0 max-w-[160px] flex-1 truncate text-[#354B6B] dark:text-slate-200">
                  {file.name}
                </span>
                <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-[#B8C7DC]">
                  {formatFileSize(file.size)}
                </span>
                {removeButton}
              </div>
            </div>
          );
        }

        return (
          <div
            key={`${file.name}-${index}`}
            className="flex items-center gap-2 rounded-lg border border-[#DCE4F0] bg-[#F7F9FE] px-2.5 py-1.5 text-[12px] dark:border-slate-700 dark:bg-slate-900"
          >
            <AttachmentTypeIcon
              mimeType={file.type}
              className="h-3.5 w-3.5 shrink-0 text-[#52627A] dark:text-slate-400"
            />
            <span className="min-w-0 max-w-[160px] flex-1 truncate text-[#354B6B] dark:text-slate-200">
              {file.name}
            </span>
            <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-[#B8C7DC]">
              {formatFileSize(file.size)}
            </span>
            {removeButton}
          </div>
        );
      })}
    </div>
  );
}
