export type ZaloDateRangePresetId =
  | "7d"
  | "lastWeek"
  | "28d"
  | "thisMonth"
  | "lastMonth"
  | "thisQuarter"
  | "lastQuarter"
  | "custom";

export const ZALO_DATE_RANGE_PRESETS: { id: ZaloDateRangePresetId; label: string }[] = [
  { id: "7d", label: "7 ngày qua" },
  { id: "lastWeek", label: "Tuần qua" },
  { id: "28d", label: "28 ngày qua" },
  { id: "thisMonth", label: "Tháng này" },
  { id: "lastMonth", label: "Tháng trước" },
  { id: "thisQuarter", label: "Quý này" },
  { id: "lastQuarter", label: "Quý trước" },
  { id: "custom", label: "Chọn ngày…" },
];

export interface ZaloCustomDateRange {
  /** ISO-8601 (YYYY-MM-DD). */
  from: string;
  to: string;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfUTCDay(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function daysAgo(from: Date, days: number): Date {
  const copy = new Date(from);
  copy.setUTCDate(copy.getUTCDate() - days);
  return copy;
}

/**
 * Resolves a preset (or the custom picker's two inputs) to a concrete
 * {from, to} day range. "custom" falls back to the 28-day range until both
 * ends have been picked, same convention as the insights filter bar.
 */
export function resolveZaloDateRange(
  preset: ZaloDateRangePresetId,
  custom?: ZaloCustomDateRange,
): ZaloCustomDateRange {
  const today = startOfUTCDay(new Date());

  switch (preset) {
    case "7d":
      return { from: isoDate(daysAgo(today, 6)), to: isoDate(today) };
    case "lastWeek": {
      // Monday-start week: getUTCDay() is 0=Sun..6=Sat.
      const daysSinceMonday = (today.getUTCDay() + 6) % 7;
      const thisMonday = daysAgo(today, daysSinceMonday);
      const lastMonday = daysAgo(thisMonday, 7);
      const lastSunday = daysAgo(thisMonday, 1);
      return { from: isoDate(lastMonday), to: isoDate(lastSunday) };
    }
    case "28d":
      return { from: isoDate(daysAgo(today, 27)), to: isoDate(today) };
    case "thisMonth": {
      const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      return { from: isoDate(from), to: isoDate(today) };
    }
    case "lastMonth": {
      const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
      const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
      return { from: isoDate(from), to: isoDate(to) };
    }
    case "thisQuarter": {
      const quarterStartMonth = Math.floor(today.getUTCMonth() / 3) * 3;
      const from = new Date(Date.UTC(today.getUTCFullYear(), quarterStartMonth, 1));
      return { from: isoDate(from), to: isoDate(today) };
    }
    case "lastQuarter": {
      const quarterStartMonth = Math.floor(today.getUTCMonth() / 3) * 3;
      const from = new Date(Date.UTC(today.getUTCFullYear(), quarterStartMonth - 3, 1));
      const to = new Date(Date.UTC(today.getUTCFullYear(), quarterStartMonth, 0));
      return { from: isoDate(from), to: isoDate(to) };
    }
    case "custom":
      if (custom?.from && custom?.to) {
        return custom.from <= custom.to ? custom : { from: custom.to, to: custom.from };
      }
      return { from: isoDate(daysAgo(today, 27)), to: isoDate(today) };
  }
}

export type ZaloChartGranularity = "day" | "week" | "month";

export interface ZaloChartPoint {
  /** Stable sort/x-axis key — a day, a week's Monday, or "YYYY-MM". */
  key: string;
  /** What's actually shown on the axis and in the tooltip. */
  label: string;
  messageCount: number;
  bulkMessageCount: number;
}

function shortDate(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Re-buckets the backend's zero-filled daily series into weeks or months —
 * done client-side since the daily points already cover every day in range,
 * so no extra request is needed to change how the line chart groups them.
 */
export function aggregateZaloChartPoints(
  daily: { date: string; messageCount: number; bulkMessageCount: number }[],
  granularity: ZaloChartGranularity,
): ZaloChartPoint[] {
  if (granularity === "day") {
    return daily.map((point) => ({
      key: point.date,
      label: shortDate(new Date(`${point.date}T00:00:00Z`)),
      messageCount: point.messageCount,
      bulkMessageCount: point.bulkMessageCount,
    }));
  }

  const buckets = new Map<string, ZaloChartPoint>();
  for (const point of daily) {
    const date = new Date(`${point.date}T00:00:00Z`);
    let key: string;
    let label: string;
    if (granularity === "week") {
      const daysSinceMonday = (date.getUTCDay() + 6) % 7;
      const monday = new Date(date);
      monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
      const sunday = new Date(monday);
      sunday.setUTCDate(sunday.getUTCDate() + 6);
      key = isoDate(monday);
      label = `${shortDate(monday)} - ${shortDate(sunday)}`;
    } else {
      key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
      label = `Th${date.getUTCMonth() + 1}/${date.getUTCFullYear()}`;
    }
    const existing = buckets.get(key);
    if (existing) {
      existing.messageCount += point.messageCount;
      existing.bulkMessageCount += point.bulkMessageCount;
    } else {
      buckets.set(key, {
        key,
        label,
        messageCount: point.messageCount,
        bulkMessageCount: point.bulkMessageCount,
      });
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
}
