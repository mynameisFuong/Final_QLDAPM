"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import { getZaloPersonalErrorMessage } from "@/services/integrations";

export function ZaloLeaveGroupDialog({
  conversationId,
  groupName,
  onClose,
  onLeft,
}: {
  conversationId: string;
  groupName: string;
  onClose: () => void;
  onLeft: (conversationId: string) => void;
}) {
  const tz = useTranslations("inbox.zalo");
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, pending]);

  async function handleConfirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await apiFetch<{ conversationId: string; left: boolean }>(
        `inbox/zalo/conversations/${encodeURIComponent(conversationId)}/members/self`,
        { method: "DELETE" },
      );
      onLeft(conversationId);
      onClose();
    } catch (caughtError) {
      setError(
        getZaloPersonalErrorMessage(caughtError) ||
          (caughtError instanceof Error
            ? caughtError.message
            : tz("leaveGroupFailed")),
      );
    } finally {
      setPending(false);
    }
  }

  const dialog = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E3E9F3] bg-white p-5 shadow-[0_24px_60px_rgba(15,35,70,0.22)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0B1628]">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
            <LogOut className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="text-[15px] font-bold text-[#17243D] dark:text-[#E6EDF7]"
            >
              {tz("leaveGroupConfirmTitle")}
            </h3>
            <p className="mt-1.5 text-[13px] leading-5 text-[#52627A] dark:text-[#A3B1C6]">
              {tz("leaveGroupConfirmDescription", { name: groupName })}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-xl border border-[#E3E9F3] bg-white px-4 py-2 text-[13px] font-semibold text-[#354B6B] transition hover:bg-[#F4F7FC] disabled:opacity-50 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7] dark:hover:bg-[#172A46]"
          >
            {tz("leaveGroupCancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {pending ? tz("leavingGroup") : tz("leaveGroupAction")}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(dialog, document.body)
    : dialog;
}
