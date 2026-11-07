"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

export function FilterBar({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}) {
  const t = useTranslations("workspaceShared.filterBar");
  const resolvedLabel = label ?? t("defaultLabel");
  return (
    <section
      aria-label={resolvedLabel}
      className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#E5EBF5] bg-white p-3 shadow-[0_2px_10px_rgba(28,56,104,0.04)] dark:border-slate-800 dark:bg-[#111827]"
    >
      {children}
    </section>
  );
}

export const filterControlClass =
  "h-9 rounded-xl border border-[#DCE4F0] bg-white px-3 text-[13px] font-medium text-[#17243D] outline-none transition focus:border-[#8DB6FB] focus:ring-4 focus:ring-[#1877F2]/10 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-[#0B1628] dark:text-slate-100";

