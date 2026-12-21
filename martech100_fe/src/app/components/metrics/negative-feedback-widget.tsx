"use client";

import {
  AlertOctagon,
  AlertTriangle,
  EyeOff,
  ShieldAlert,
  UserMinus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { NegativeFeedbackMetric } from "@/types/insights";
import { formatNumber } from "../charts/chart-kit";

/**
 * Risk thresholds as a share of reach. A hide is mild and common; a spam
 * report is rare and expensive — Facebook demotes a Page's distribution for
 * it — so the same rate means very different things per signal.
 */
const SIGNALS = [
  {
    key: "hidePost" as const,
    labelKey: "hidePost" as const,
    hint: "Hide Post",
    icon: EyeOff,
    color: "var(--status-warning)",
    warnRate: 0.05,
    criticalRate: 0.12,
  },
  {
    key: "hideAllPosts" as const,
    labelKey: "hideAllPosts" as const,
    hint: "Hide All Posts",
    icon: AlertTriangle,
    color: "var(--status-serious)",
    warnRate: 0.01,
    criticalRate: 0.03,
  },
  {
    key: "reportSpam" as const,
    labelKey: "reportSpam" as const,
    hint: "Report as Spam",
    icon: ShieldAlert,
    color: "var(--status-critical)",
    warnRate: 0.004,
    criticalRate: 0.01,
  },
  {
    key: "unlikePage" as const,
    labelKey: "unlikePage" as const,
    hint: "Unlike Page",
    icon: UserMinus,
    color: "var(--status-critical)",
    warnRate: 0.02,
    criticalRate: 0.05,
  },
];

type Level = "ok" | "warning" | "critical";

function levelOf(rate: number, warn: number, critical: number): Level {
  if (rate >= critical) return "critical";
  if (rate >= warn) return "warning";
  return "ok";
}

const LEVEL_BADGE: Record<Level, string> = {
  ok: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  warning: "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  critical: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
};

/**
 * Warning-bar readout of negative feedback.
 *
 * Status colour never carries the meaning alone: every row pairs it with an
 * icon and a written level ("Nguy cơ cao"), per the status-palette rule.
 */
export function NegativeFeedbackWidget({
  metric,
  showUnlikePage = true,
  title,
  description,
}: {
  metric: NegativeFeedbackMetric;
  /** Unlike-Page only exists at Page level, not per post. */
  showUnlikePage?: boolean;
  title?: string;
  description?: string;
}) {
  const t = useTranslations("components.negativeFeedbackWidget");
  const resolvedTitle = title ?? t("defaultTitle");
  const LEVEL_TEXT: Record<Level, string> = {
    ok: t("level.ok"),
    warning: t("level.warning"),
    critical: t("level.critical"),
  };
  const signals = SIGNALS.filter(
    (signal) => showUnlikePage || signal.key !== "unlikePage",
  );

  const worst = signals.reduce<Level>((acc, signal) => {
    const rate = metric.reach > 0 ? (metric[signal.key] / metric.reach) * 100 : 0;
    const level = levelOf(rate, signal.warnRate, signal.criticalRate);
    if (level === "critical" || acc === "critical") return "critical";
    if (level === "warning") return "warning";
    return acc;
  }, "ok");

  // Scale bars against the largest signal so small counts stay visible.
  const maxCount = Math.max(...signals.map((s) => metric[s.key]), 1);

  return (
    <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_4px_18px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold tracking-[-0.01em] text-[#17243D] dark:text-slate-100">
            {resolvedTitle}
          </h3>
          <p className="mt-0.5 text-[12px] text-[#71819A] dark:text-slate-400">
            {description ?? t("reachNote", { count: formatNumber(metric.reach) })}
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${LEVEL_BADGE[worst]}`}
        >
          {worst === "ok" ? (
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {LEVEL_TEXT[worst]}
        </span>
      </div>

      <ul className="space-y-3.5">
        {signals.map((signal) => {
          const count = metric[signal.key];
          const rate = metric.reach > 0 ? (count / metric.reach) * 100 : 0;
          const level = levelOf(rate, signal.warnRate, signal.criticalRate);
          const Icon = signal.icon;

          return (
            <li key={signal.key}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <Icon
                    className="h-3.5 w-3.5 shrink-0 text-[#8290A8] dark:text-[#B8C7DC]"
                    aria-hidden="true"
                  />
                  <span className="text-[13px] font-medium text-[#354B6B] dark:text-slate-300">
                    {t(`signal.${signal.labelKey}`)}
                  </span>
                  <span className="hidden shrink-0 text-[11px] text-[#A3B0C4] dark:text-[#B8C7DC] 2xl:inline">
                    {signal.hint}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[13px] font-bold tabular-nums text-[#17243D] dark:text-slate-100">
                    {formatNumber(count)}
                  </span>
                  <span className="w-14 text-right text-[12px] tabular-nums text-[#8290A8] dark:text-[#B8C7DC]">
                    {rate.toFixed(3)}%
                  </span>
                </span>
              </div>

              <div
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#F1F5FB] dark:bg-slate-800"
                role="img"
                aria-label={t("signalAriaLabel", {
                  label: t(`signal.${signal.labelKey}`),
                  count: formatNumber(count),
                  rate: rate.toFixed(3),
                  level: LEVEL_TEXT[level],
                })}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max((count / maxCount) * 100, count > 0 ? 3 : 0)}%`,
                    backgroundColor: signal.color,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
