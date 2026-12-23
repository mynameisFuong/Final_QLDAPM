"use client";

import { useTranslations } from "next-intl";
import type { AppNotification } from "@/context/NotificationsContext";

const channels = ["zalo", "facebook", "tiktok", "youtube"] as const;
export type SourceFilter = "all" | "martech" | typeof channels[number];

export function notificationSource(item: AppNotification): Exclude<SourceFilter, "all"> {
  if (item.type.startsWith("ORG_")) return "martech";
  for (const value of [item.data?.source, item.data?.platform, item.type, item.link]) {
    if (typeof value !== "string") continue;
    const lower = value.toLowerCase().split("?")[0];
    const match = channels.find((key) => lower.split(/[^a-z]+/).includes(key));
    if (match) return match;
    if (lower.startsWith("fb_") || lower.startsWith("/inbox")) return "facebook";
  }
  return "martech";
}

export function SourceLabel({ item }: { item: AppNotification }) {
  const t = useTranslations("notifications.sources");
  return <span className="text-[11px] font-semibold text-app-primary-ink">{t(notificationSource(item))}</span>;
}

export function SourcePicker({ value, onChange }: {
  value: SourceFilter;
  onChange: (source: SourceFilter) => void;
}) {
  const t = useTranslations("notifications.sources");
  return (
    <select
      aria-label={t("label")}
      value={value}
      onChange={(event) => onChange(event.target.value as SourceFilter)}
      className="rounded-lg border border-app-border bg-app-surface px-2 py-1.5 text-xs font-medium text-app-ink"
    >
      {(["all", "martech", ...channels] as const).map((key) => (
        <option key={key} value={key}>{t(key)}</option>
      ))}
    </select>
  );
}
