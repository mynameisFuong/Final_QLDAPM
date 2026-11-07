"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarDays, Check, ChevronDown, Layers, Radio } from "lucide-react";
import { rangeForDays } from "@/lib/insights-client";
import { TREND_GRANULARITIES, type TrendGranularity } from "@/lib/trend-granularity";
import type { DateRangePresetId, PageOption, ReachSource } from "@/types/insights";

export const DATE_PRESETS: { id: DateRangePresetId; label: string; days: number }[] = [
  { id: "7d", label: "7 ngày qua", days: 7 },
  { id: "28d", label: "28 ngày qua", days: 28 },
  { id: "month", label: "Tháng này", days: new Date().getDate() },
];

/**
 * Reach sources. One at a time, never stacked: a person reached both
 * organically and by a boost counts once in "Tổng" but shows up under both
 * sources, so the three parts legitimately overshoot the total.
 */
export const REACH_SOURCES: { id: ReachSource; label: string; hint: string }[] = [
  { id: "all", label: "Tổng tiếp cận", hint: "tất cả nguồn" },
  { id: "organic", label: "Tự nhiên (organic)", hint: "không trả phí" },
  { id: "paid", label: "Quảng cáo (boost)", hint: "từ ngân sách ads" },
  { id: "viral", label: "Lan truyền (viral)", hint: "qua chia sẻ của bạn bè" },
];

export function reachSourceLabel(source: ReachSource): string {
  return REACH_SOURCES.find((option) => option.id === source)?.label ?? "Tổng tiếp cận";
}

export function reachSourceHint(source: ReachSource): string {
  return REACH_SOURCES.find((option) => option.id === source)?.hint ?? "tất cả nguồn";
}

export interface CustomDateRange {
  /** ISO-8601 (YYYY-MM-DD). */
  from: string;
  to: string;
}

const CONTROL =
  "h-9 appearance-none rounded-xl border border-[#E5EBF5] bg-white pl-9 pr-8 text-[13px] font-medium text-[#17243D] outline-none transition focus:border-[#FDBA8C] focus:ring-4 focus:ring-orange-500/10 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-100";

const DATE_INPUT =
  "h-9 rounded-xl border border-[#E5EBF5] bg-white px-3 text-[13px] font-medium text-[#17243D] outline-none transition focus:border-[#FDBA8C] focus:ring-4 focus:ring-orange-500/10 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-100";

/**
 * "Chọn Fanpage" as a multi-select: `selectedPageIds` empty means every Page
 * (the old "Tất cả các Page" option); non-empty is that exact subset. A
 * popover with checkboxes rather than a native <select multiple> since the
 * latter needs ctrl/cmd-click, which most users never discover.
 */
function PageMultiSelect({
  pages,
  selectedPageIds,
  onChange,
}: {
  pages: PageOption[];
  selectedPageIds: string[];
  onChange: (pageIds: string[]) => void;
}) {
  const t = useTranslations("components.insightsFilterBar");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const label =
    selectedPageIds.length === 0
      ? t("allPages")
      : selectedPageIds.length === 1
        ? (pages.find((page) => page.pageId === selectedPageIds[0])?.pageName ?? t("onePage"))
        : t("pagesSelected", { count: selectedPageIds.length });

  function toggle(pageId: string) {
    onChange(
      selectedPageIds.includes(pageId)
        ? selectedPageIds.filter((id) => id !== pageId)
        : [...selectedPageIds, pageId],
    );
  }

  // "Tất cả" above represents every Page as the empty-array shorthand, so
  // every individual box reads unchecked even though all of them are in
  // scope. This toggle instead checks (or clears) every box explicitly, for
  // anyone who wants to start from "everything" and then remove a few.
  const allChecked = pages.length > 0 && selectedPageIds.length === pages.length;
  const someChecked = selectedPageIds.length > 0 && !allChecked;
  function toggleSelectAll() {
    onChange(allChecked ? [] : pages.map((page) => page.pageId));
  }

  return (
    <div className="relative" ref={containerRef}>
      <Layers
        className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
        aria-hidden="true"
      />
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`${CONTROL} flex w-[200px] items-center justify-between text-left`}
      >
        <span className="truncate">{label}</span>
      </button>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
        aria-hidden="true"
      />

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 top-[calc(100%+6px)] z-30 max-h-80 w-[260px] overflow-y-auto rounded-xl border border-[#E5EBF5] bg-white p-1.5 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedPageIds.length === 0}
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] dark:text-slate-100 dark:hover:bg-white/5"
          >
            {t("allPages")}
            {selectedPageIds.length === 0 && <Check className="h-4 w-4 text-[#F97316]" aria-hidden="true" />}
          </button>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5">
            <input
              type="checkbox"
              checked={allChecked}
              ref={(el) => {
                if (el) el.indeterminate = someChecked;
              }}
              onChange={toggleSelectAll}
              className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#F97316] focus:ring-orange-500/30 dark:border-slate-600"
            />
            {t("selectAllCount", { count: pages.length })}
          </label>
          <div className="my-1 h-px bg-[#EDF1F7] dark:bg-slate-800" />
          {pages.map((page) => {
            const checked = selectedPageIds.includes(page.pageId);
            return (
              <label
                key={page.pageId}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(page.pageId)}
                  className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#F97316] focus:ring-orange-500/30 dark:border-slate-600"
                />
                <span className="truncate">{page.pageName}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * One filter row, above everything it scopes — never inside a chart card and
 * never per-chart, so every number on the page describes the same slice.
 */
export function InsightsFilterBar({
  pages,
  selectedPageIds,
  onPageIdsChange,
  preset,
  onPresetChange,
  customRange,
  onCustomRangeChange,
  showPageFilter = true,
  granularity,
  onGranularityChange,
  reachSource,
  onReachSourceChange,
  right,
}: {
  pages: PageOption[];
  /** Empty = every Page ("Tất cả các Page"); otherwise the exact subset chosen. */
  selectedPageIds: string[];
  onPageIdsChange: (pageIds: string[]) => void;
  preset: DateRangePresetId;
  onPresetChange: (preset: DateRangePresetId) => void;
  customRange?: CustomDateRange;
  onCustomRangeChange?: (range: CustomDateRange) => void;
  showPageFilter?: boolean;
  /** Shared bucket size for every trend chart below the bar — set together, read together. */
  granularity?: TrendGranularity;
  onGranularityChange?: (granularity: TrendGranularity) => void;
  /** Scopes the reach KPI card and the reach chart to one source. */
  reachSource?: ReachSource;
  onReachSourceChange?: (source: ReachSource) => void;
  right?: React.ReactNode;
}) {
  const t = useTranslations("components.insightsFilterBar");
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {showPageFilter && (
        <PageMultiSelect pages={pages} selectedPageIds={selectedPageIds} onChange={onPageIdsChange} />
      )}

      <div className="relative">
        <CalendarDays
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
          aria-hidden="true"
        />
        <select
          aria-label={t("dateRange")}
          value={preset}
          onChange={(event) =>
            onPresetChange(event.target.value as DateRangePresetId)
          }
          className={CONTROL}
        >
          {DATE_PRESETS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
          <option value="custom">{t("customDateOption")}</option>
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
          aria-hidden="true"
        />
      </div>

      {preset === "custom" && onCustomRangeChange && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label={t("fromDate")}
            value={customRange?.from ?? ""}
            max={customRange?.to || undefined}
            onChange={(event) =>
              onCustomRangeChange({
                from: event.target.value,
                to: customRange?.to ?? event.target.value,
              })
            }
            className={DATE_INPUT}
          />
          <span className="text-[13px] text-[#8290A8] dark:text-slate-500">–</span>
          <input
            type="date"
            aria-label={t("toDate")}
            value={customRange?.to ?? ""}
            min={customRange?.from || undefined}
            onChange={(event) =>
              onCustomRangeChange({
                from: customRange?.from ?? event.target.value,
                to: event.target.value,
              })
            }
            className={DATE_INPUT}
          />
        </div>
      )}

      {reachSource && onReachSourceChange && (
        <div className="relative">
          <Radio
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
            aria-hidden="true"
          />
          <select
            aria-label={t("reachSource")}
            value={reachSource}
            onChange={(event) =>
              onReachSourceChange(event.target.value as ReachSource)
            }
            className={CONTROL}
          >
            {REACH_SOURCES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8] dark:text-slate-500"
            aria-hidden="true"
          />
        </div>
      )}

      {granularity && onGranularityChange && (
        <div
          role="group"
          aria-label={t("groupDataBy")}
          className="flex items-center gap-0.5 rounded-xl border border-[#E5EBF5] bg-white p-0.5 dark:border-slate-700 dark:bg-[#111827]"
        >
          {TREND_GRANULARITIES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={granularity === option.id}
              onClick={() => onGranularityChange(option.id)}
              className={`h-8 whitespace-nowrap rounded-[10px] px-2.5 text-[12px] font-semibold transition ${
                granularity === option.id
                  ? "bg-[#F97316] text-white"
                  : "text-[#52627A] hover:bg-[#F1F5FB] dark:text-slate-400 dark:hover:bg-white/5"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

export function daysForPreset(preset: DateRangePresetId): number {
  return DATE_PRESETS.find((option) => option.id === preset)?.days ?? 28;
}

/**
 * The actual {from, to} a preset resolves to. For "custom", falls back to the
 * 28-day default until the reader has picked both ends of the range.
 */
export function resolveDateRange(
  preset: DateRangePresetId,
  customRange?: CustomDateRange,
): CustomDateRange {
  if (preset === "custom" && customRange?.from && customRange?.to) {
    return customRange.from <= customRange.to
      ? customRange
      : { from: customRange.to, to: customRange.from };
  }
  return rangeForDays(daysForPreset(preset));
}
