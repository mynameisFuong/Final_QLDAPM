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
      className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-app-border bg-app-surface p-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
    >
      {children}
    </section>
  );
}

export const filterControlClass =
  "h-9 rounded-xl border border-app-border bg-app-field px-3 text-[13px] font-medium text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15 disabled:cursor-not-allowed disabled:opacity-60";
