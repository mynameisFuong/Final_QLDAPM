"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Table2, LineChart as LineChartIcon } from "lucide-react";

/** Fixed categorical order. Never cycled, never reassigned by rank. */
export const SERIES = {
  s1: "var(--series-1)",
  s2: "var(--series-2)",
  s3: "var(--series-3)",
  s4: "var(--series-4)",
} as const;

export const STATUS = {
  good: "var(--status-good)",
  warning: "var(--status-warning)",
  serious: "var(--status-serious)",
  critical: "var(--status-critical)",
} as const;

export const AXIS_PROPS = {
  stroke: "var(--chart-axis)",
  tick: { fill: "var(--chart-ink-muted)", fontSize: 11 },
  tickLine: false,
} as const;

export const GRID_PROPS = {
  stroke: "var(--chart-grid)",
  strokeDasharray: "0", // solid hairline — dashed grids read as thresholds
  vertical: false,
} as const;

export function formatCompact(value: number): string {
  return new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(value));
}

export function formatCurrency(value: number, currency = "VND"): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

// ------------------------------------------------------------------ tooltip

export type TooltipRow = {
  name: string;
  value: string;
  color: string;
};

/**
 * Shared tooltip body. Values lead (strong ink), series names follow — the
 * reader already knows the series and wants the number. Series identity is a
 * short line key, never coloured text.
 */
export function TooltipCard({
  title,
  rows,
}: {
  title: string;
  rows: TooltipRow[];
}) {
  return (
    <div className="pointer-events-none rounded-xl border border-[#E5EBF5] bg-white px-3 py-2.5 shadow-[0_8px_24px_rgba(15,30,60,0.14)] dark:border-slate-700 dark:bg-[#0B1120]">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#8290A8] dark:text-slate-500">
        {title}
      </p>
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center gap-2 text-[13px]">
            <span
              aria-hidden="true"
              className="h-0.5 w-3.5 shrink-0 rounded-full"
              style={{ backgroundColor: row.color }}
            />
            <span className="font-bold tabular-nums text-[#17243D] dark:text-slate-100">
              {row.value}
            </span>
            <span className="truncate text-[#71819A] dark:text-slate-400">
              {row.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------- legend

export type LegendItem = {
  label: string;
  color: string;
  /** Lines render a stroke key; bars and areas render a swatch. */
  shape?: "line" | "rect";
};

/** A legend is always present for two or more series. */
export function ChartLegend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((item) => (
        <li
          key={item.label}
          className="flex items-center gap-1.5 text-[12px] text-[#52627A] dark:text-slate-400"
        >
          <span
            aria-hidden="true"
            className={
              item.shape === "rect"
                ? "h-2.5 w-2.5 rounded-[3px]"
                : "h-0.5 w-3.5 rounded-full"
            }
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

// -------------------------------------------------------------- chart shell

/**
 * Card wrapper giving every chart the same anatomy: title, optional
 * description, legend, the plot, and a table-view twin.
 *
 * The table toggle is not a nicety — several categorical hues sit below 3:1
 * against the light surface, and the accessible relief for that is a readable
 * table of the same numbers.
 */
export function ChartCard({
  title,
  description,
  legend,
  table,
  action,
  children,
}: {
  title: string;
  description?: string;
  legend?: LegendItem[];
  table: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("components.chartKit");
  const [showTable, setShowTable] = useState(false);
  const panelId = useId();

  return (
    <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_4px_18px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold tracking-[-0.01em] text-[#17243D] dark:text-slate-100">
            {title}
          </h3>
          {description && (
            <p className="mt-0.5 text-[12px] text-[#71819A] dark:text-slate-400">
              {description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {action}
          <button
            type="button"
            onClick={() => setShowTable((value) => !value)}
            aria-expanded={showTable}
            aria-controls={panelId}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5EBF5] px-2.5 text-[12px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-400 dark:hover:bg-white/5"
          >
            {showTable ? (
              <LineChartIcon className="h-3.5 w-3.5" />
            ) : (
              <Table2 className="h-3.5 w-3.5" />
            )}
            {showTable ? t("viewChart") : t("viewTable")}
          </button>
        </div>
      </div>

      {legend && legend.length > 1 && (
        <div className="mb-3">
          <ChartLegend items={legend} />
        </div>
      )}

      <div id={panelId}>
        {showTable ? (
          <div className="max-h-[320px] overflow-auto">{table}</div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

/**
 * Horizontally-scrollable plot area: the inner track stays at least as wide
 * as the card, but grows past it once there are more points than comfortably
 * fit (daily granularity over a long range), so bars/ticks never get crushed
 * — the reader scrolls instead of squinting.
 */
export function ScrollableChart({
  pointCount,
  minPointWidth = 34,
  children,
}: {
  pointCount: number;
  minPointWidth?: number;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto w-full">
      <div style={{ width: "100%", minWidth: pointCount * minPointWidth }}>
        {children}
      </div>
    </div>
  );
}

/** Consistent table styling for every chart's table-view twin. */
export function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="w-full border-collapse text-[13px]">
      <thead className="sticky top-0 bg-white dark:bg-[#111827]">
        <tr>
          {headers.map((header, index) => (
            <th
              key={header}
              scope="col"
              className={`border-b border-[#E5EBF5] px-2 py-2 font-semibold text-[#52627A] dark:border-slate-800 dark:text-slate-400 ${
                index === 0 ? "text-left" : "text-right"
              }`}
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={String(row[0])}>
            {row.map((cell, index) => (
              <td
                key={index}
                className={`border-b border-[#F1F5FB] px-2 py-1.5 text-[#17243D] dark:border-slate-800/60 dark:text-slate-200 ${
                  index === 0
                    ? "text-left"
                    : "text-right tabular-nums"
                }`}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
