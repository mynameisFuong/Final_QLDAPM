"use client";

import type { LucideIcon } from "lucide-react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";
import type { MetricDelta, MetricPolarity } from "@/types/insights";

type MetricCardProps = {
  label: string;
  /** Pre-formatted headline value, e.g. "1,2 Tr" or "4,21%". */
  value: string;
  delta?: MetricDelta | null;
  /** Decides whether a rise is painted as good or bad. */
  polarity?: MetricPolarity;
  icon: LucideIcon;
  /** Context line under the value, e.g. "so với 28 ngày trước". */
  hint?: string;
  loading?: boolean;
};

/**
 * KPI tile: big number, trend direction, and the period-over-period delta.
 *
 * The delta badge pairs an arrow icon with the sign, so the good/bad reading
 * never rests on colour alone.
 */
export function MetricCard({
  label,
  value,
  delta,
  polarity = "higher-is-better",
  icon: Icon,
  hint,
  loading = false,
}: MetricCardProps) {
  const t = useTranslations("components.metricCard");
  const change = delta?.changePercent ?? null;
  const isFlat = change === null || Math.abs(change) < 0.05;
  const isUp = change !== null && change > 0;
  // "Good" means the metric moved the way this metric should move.
  const isGood =
    polarity === "higher-is-better" ? isUp : change !== null && change < 0;

  const TrendIcon = isFlat ? Minus : isUp ? TrendingUp : TrendingDown;

  const badgeClass = isFlat
    ? "bg-[#F1F5FB] text-[#71819A] dark:bg-slate-800 dark:text-slate-400"
    : isGood
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300";

  return (
    <article className="rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_4px_18px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="flex items-start justify-between gap-3">
        <p className="truncate text-[12px] font-medium text-[#71819A] dark:text-slate-400">
          {label}
        </p>
        <Icon
          className="h-4 w-4 shrink-0 text-[#8290A8] dark:text-slate-500"
          aria-hidden="true"
        />
      </div>

      {loading ? (
        <div className="mt-2.5 h-8 w-24 animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
      ) : (
        // Proportional figures: tabular-nums makes display-size numbers look loose.
        <p className="mt-1.5 text-[26px] font-bold leading-9 tracking-[-0.03em] text-[#13213A] dark:text-slate-50">
          {value}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {delta && !loading && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums ${badgeClass}`}
          >
            <TrendIcon className="h-3 w-3" aria-hidden="true" />
            {isFlat
              ? t("unchanged")
              : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`}
          </span>
        )}
        {hint && (
          <span className="truncate text-[12px] text-[#8290A8] dark:text-slate-500">
            {hint}
          </span>
        )}
      </div>
    </article>
  );
}
