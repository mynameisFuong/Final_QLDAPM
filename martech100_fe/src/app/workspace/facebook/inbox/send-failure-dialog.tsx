"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertIcon, ExternalLinkIcon } from "@/app/workspace/components/icons";
import type { InboxConversation } from "./inbox-model";

export type SendFailureState = {
  message: string;
  conversation: InboxConversation;
  draft: string;
};

/**
 * Shown when Messenger refuses a reply (typically outside Facebook's 24-hour
 * messaging window). Keeps the draft ready to copy and links directly to the
 * Page inbox on Facebook.
 */
export function SendFailureDialog({
  failure,
  onClose,
}: {
  failure: SendFailureState;
  onClose: () => void;
}) {
  const t = useTranslations("inbox.inboxDashboard");
  const tc = useTranslations("common");
  const [copied, setCopied] = useState(false);
  const { conversation, draft, message } = failure;

  const facebookUrl =
    conversation.link ??
    `https://www.facebook.com/${conversation.page.id}/inbox`;

  const copyDraft = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-failure-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label={tc("close")}
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
      />
      <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#111827]">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300">
            <AlertIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="send-failure-title"
              className="text-[15px] font-bold text-[#17243D] dark:text-slate-100"
            >
              {t("sendFailureTitle")}
            </h2>
            <p className="mt-1 text-[13px] text-[#52627A] dark:text-slate-400">
              {message}
            </p>
            <p className="mt-2 text-[12px] text-[#71819A] dark:text-[#B8C7DC]">
              {t.rich("sendFailureHint", {
                name: conversation.customer.name,
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
          </div>
        </div>

        {draft && (
          <div className="mt-3 rounded-xl border border-[#E5EBF5] bg-[#F7F9FE] p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="whitespace-pre-wrap break-words text-[13px] text-[#354B6B] dark:text-slate-200">
              {draft}
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {draft && (
            <button
              type="button"
              onClick={copyDraft}
              className="h-9 rounded-xl border border-[#DCE4F0] px-3 text-[13px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
            >
              {copied ? t("copied") : t("copyContent")}
            </button>
          )}
          <a
            href={facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 text-[13px] font-semibold text-white transition hover:bg-[#1D4ED8]"
          >
            {t("messageViaFacebook")}
            <ExternalLinkIcon className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl px-3 text-[13px] font-semibold text-[#71819A] transition hover:bg-[#F1F5FB] dark:text-slate-400 dark:hover:bg-white/5"
          >
            {tc("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
