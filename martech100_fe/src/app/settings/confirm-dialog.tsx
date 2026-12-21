"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Confirmation modal built on <dialog> so focus trapping, Esc-to-close and
 * the backdrop come from the platform rather than hand-rolled key handlers.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useTranslations("settings.confirmDialog");
  const tc = useTranslations("common");
  const resolvedCancelLabel = cancelLabel ?? tc("cancel");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      aria-label={title}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(420px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-[#E5EBF5] bg-white p-0 text-[#17243D] shadow-[0_20px_50px_rgba(15,30,60,0.25)] backdrop:bg-black/40 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-100"
    >
      <div className="p-6">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">{title}</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-[#71819A] dark:text-slate-400">
          {description}
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="h-10 rounded-xl px-4 text-[13px] font-semibold text-[#354B6B] transition hover:bg-[#F1F5FB] disabled:opacity-60 dark:text-slate-300 dark:hover:bg-white/5"
          >
            {resolvedCancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`h-10 rounded-xl px-4 text-[13px] font-semibold text-white transition disabled:cursor-wait disabled:opacity-70 ${
              destructive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-app-primary hover:bg-app-primary-hover"
            }`}
          >
            {busy ? t("processing") : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
