"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import type { ZaloQrModalState } from "@/hooks/use-zalo-personal-connection";
import type { ZaloPersonalConnectChallenge } from "@/services/integrations";
import { AlertIcon, CheckIcon, CloseIcon } from "@/app/workspace/components/icons";

type ZaloPersonalQrModalProps = {
  isOpen: boolean;
  state: ZaloQrModalState;
  challenge: ZaloPersonalConnectChallenge | null;
  secondsRemaining: number;
  error: string | null;
  onClose: () => void;
  onRetry: () => void | Promise<void>;
};

function LoadingSpinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${className} animate-spin rounded-full border-2 border-current border-r-transparent`}
    />
  );
}

function formatCountdown(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${remainingSeconds
    .toString()
    .padStart(2, "0")}`;
}

export function ZaloPersonalQrModal({
  isOpen,
  state,
  challenge,
  secondsRemaining,
  error,
  onClose,
  onRetry,
}: ZaloPersonalQrModalProps) {
  const t = useTranslations("workspaceZaloDashboard.qrModal");
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const showQr =
    challenge !== null && (state === "waiting" || state === "confirming");

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="zalo-qr-modal-title"
        className="max-h-[95dvh] w-full overflow-y-auto rounded-t-3xl border border-white/70 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827] sm:max-w-[480px] sm:rounded-3xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800 sm:px-6">
          <div>
            <h2
              id="zalo-qr-modal-title"
              className="text-lg font-bold tracking-[-0.02em] text-[#17243D] dark:text-white"
            >
              {t("title")}
            </h2>
            <p className="mt-1 text-xs leading-5 text-[#71819A] dark:text-slate-400">
              {t("subtitle")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeAriaLabel")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#71819A] transition hover:bg-slate-100 hover:text-[#17243D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </header>

        <div className="px-5 py-6 sm:px-7">
          {state === "loading" && (
            <div
              role="status"
              className="flex min-h-[330px] flex-col items-center justify-center text-center"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-[#0068FF] dark:bg-blue-500/10 dark:text-blue-300">
                <LoadingSpinner className="h-7 w-7" />
              </span>
              <p className="mt-5 text-sm font-semibold text-[#263854] dark:text-slate-200">
                {t("generatingQr")}
              </p>
              <p className="mt-1.5 text-xs text-[#71819A] dark:text-slate-400">
                {t("keepWindowOpen")}
              </p>
            </div>
          )}

          {showQr && (
            <div className="flex flex-col items-center text-center">
              <div className="rounded-3xl border border-[#DCE6F5] bg-white p-3 shadow-[0_12px_32px_rgba(15,52,96,0.12)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- the backend returns an ephemeral data URL for this QR challenge */}
                <img
                  src={challenge.qrCode}
                  alt={t("qrAlt")}
                  className="h-[min(72vw,280px)] w-[min(72vw,280px)] object-contain sm:h-[280px] sm:w-[280px]"
                />
              </div>

              <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#0068FF] dark:bg-blue-500/10 dark:text-blue-300">
                {state === "confirming" ? (
                  <LoadingSpinner className="h-3.5 w-3.5" />
                ) : (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#0068FF]" />
                )}
                {state === "confirming"
                  ? t("confirmingAccount")
                  : t("waitingScan")}
              </div>

              <p className="mt-4 max-w-sm text-sm leading-6 text-[#526681] dark:text-slate-300">
                {t("scanInstructions")}
              </p>

              <div className="mt-4 flex items-center gap-2 text-xs text-[#71819A] dark:text-slate-400">
                <span>{t("expiresIn")}</span>
                <time
                  dateTime={challenge.expiresAt}
                  className="min-w-[52px] rounded-lg bg-slate-100 px-2 py-1 font-mono font-bold tabular-nums text-[#354B6B] dark:bg-slate-800 dark:text-slate-200"
                >
                  {formatCountdown(secondsRemaining)}
                </time>
              </div>
            </div>
          )}

          {state === "expired" && (
            <div className="flex min-h-[330px] flex-col items-center justify-center text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertIcon className="h-7 w-7" />
              </span>
              <p className="mt-5 text-base font-bold text-[#263854] dark:text-slate-100">
                {t("expired")}
              </p>
              <p className="mt-1.5 text-sm text-[#71819A] dark:text-slate-400">
                {t("expiredDescription")}
              </p>
              <button
                type="button"
                onClick={() => void onRetry()}
                className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-[#0068FF] px-5 text-sm font-semibold text-white transition hover:bg-[#0059DB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                {t("newQrButton")}
              </button>
            </div>
          )}

          {state === "error" && (
            <div className="flex min-h-[330px] flex-col items-center justify-center text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                <AlertIcon className="h-7 w-7" />
              </span>
              <p role="alert" className="mt-5 text-base font-bold text-[#263854] dark:text-slate-100">
                {error ?? t("errorDefault")}
              </p>
              <button
                type="button"
                onClick={() => void onRetry()}
                className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-[#0068FF] px-5 text-sm font-semibold text-white transition hover:bg-[#0059DB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                {t("retry")}
              </button>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-center gap-2 border-t border-[#EDF1F7] px-5 py-3 text-[11px] text-[#8290A8] dark:border-slate-800 dark:text-[#B8C7DC]">
          <CheckIcon className="h-3.5 w-3.5" />
          {t("footerNote")}
        </footer>
      </section>
    </div>
  );
}
