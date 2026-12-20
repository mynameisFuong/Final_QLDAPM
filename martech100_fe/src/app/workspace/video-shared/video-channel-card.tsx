"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock, Eye } from "lucide-react";
import { videoUi } from "./video-tokens";

export type VideoChannelBadgeKind = "oauth" | "public";

export function VideoChannelCard({
  avatar,
  name,
  handle,
  connectionKind,
  connectionLabel,
  metrics,
  lastSyncedAt,
  syncError,
  adminLabel,
  actions,
}: {
  avatar: ReactNode;
  name: string;
  handle?: string | null;
  connectionKind: VideoChannelBadgeKind;
  connectionLabel?: string;
  metrics: Array<{ label: string; value: string }>;
  lastSyncedAt?: string | null;
  syncError?: string | null;
  adminLabel?: string | null;
  actions?: ReactNode;
}) {
  const t = useTranslations("workspaceShared.video.channel");
  const locale = useLocale();
  const isOAuth = connectionKind === "oauth";
  const badgeText = connectionLabel ?? t(isOAuth ? "oauth" : "public");

  return (
    <article
      className={`${videoUi.card} flex flex-col justify-between gap-4 p-4 sm:p-5`}
    >
      <div className="flex items-start gap-3.5">
        <div className="shrink-0">{avatar}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`truncate text-[15px] font-bold ${videoUi.textPrimary}`}
            >
              {name}
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                isOAuth
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-600 dark:bg-white/[0.08] dark:text-slate-300"
              }`}
            >
              {isOAuth ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Eye className="h-3 w-3" aria-hidden="true" />
              )}
              {badgeText}
            </span>
          </div>
          {handle && (
            <p className={`mt-0.5 truncate text-xs ${videoUi.textMuted}`}>
              {handle}
            </p>
          )}
          <div
            className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] ${videoUi.textMuted}`}
          >
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {lastSyncedAt
                ? t("synced", {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(lastSyncedAt)),
                  })
                : t("neverSynced")}
            </span>
            {adminLabel && <span>{t("admin", { name: adminLabel })}</span>}
          </div>
        </div>
      </div>

      {syncError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">{syncError}</span>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className={`rounded-xl px-3 py-2 ${videoUi.inset}`}
          >
            <dt
              className={`truncate text-[11px] font-medium ${videoUi.textMuted}`}
            >
              {metric.label}
            </dt>
            <dd
              className={`mt-0.5 truncate text-sm font-bold tabular-nums ${videoUi.textPrimary}`}
            >
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>

      {actions && (
        <div
          className={`flex flex-wrap items-center justify-end gap-2 border-t pt-3 ${videoUi.divider}`}
        >
          {actions}
        </div>
      )}
    </article>
  );
}
