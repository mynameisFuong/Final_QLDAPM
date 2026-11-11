"use client";

import { useTranslations } from "next-intl";
import { CheckIcon, CloseIcon } from "@/app/workspace/components/icons";

export function LoadingSpinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${className} animate-spin rounded-full border-2 border-current border-r-transparent`}
    />
  );
}

export function ZaloMark() {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0068FF] text-sm font-extrabold tracking-[-0.04em] text-white shadow-[0_8px_20px_rgba(0,104,255,0.22)]">
      Zalo
    </span>
  );
}

/**
 * Marks which of the two Zalo integration methods a card is. The unofficial
 * one carries real account risk, so it is labelled everywhere it appears
 * rather than only in the fine print.
 */
export function MethodBadge({ official }: { official: boolean }) {
  const t = useTranslations("workspaceZalo.shared");
  return official ? (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
      {t("official")}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
      {t("unofficial")}
    </span>
  );
}

export type Capability = { supported: boolean; text: string };

/** What a method can and cannot do, so the trade-off is visible up front. */
export function CapabilityList({
  capabilities,
}: {
  capabilities: Capability[];
}) {
  return (
    <ul className="space-y-1.5">
      {capabilities.map((capability) => (
        <li
          key={capability.text}
          className="flex items-start gap-2 text-[12px] leading-5"
        >
          {capability.supported ? (
            <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <CloseIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B8C4D9] dark:text-slate-600" />
          )}
          <span
            className={
              capability.supported
                ? "text-[#354B6B] dark:text-slate-300"
                : "text-[#8290A8] dark:text-slate-500"
            }
          >
            {capability.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
