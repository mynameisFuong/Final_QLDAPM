/**
 * Groups a daily time series into coarser buckets (week / 28 days / month /
 * quarter) so the same trend charts can show either daily noise or the
 * longer-run shape, driven by one control shared across every chart.
 */

export type TrendGranularity = "day" | "week" | "28d" | "month" | "quarter";

export const TREND_GRANULARITIES: { id: TrendGranularity; label: string }[] = [
  { id: "day", label: "Ngày" },
  { id: "week", label: "Tuần" },
  { id: "28d", label: "28 ngày" },
  { id: "month", label: "Tháng" },
  { id: "quarter", label: "Quý" },
];

/** Monday of the ISO week containing `date`. */
function isoWeekStart(date: Date): Date {
  const result = new Date(date);
  const day = result.getUTCDay() || 7; // Sunday -> 7
  if (day !== 1) result.setUTCDate(result.getUTCDate() - (day - 1));
  return result;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Stable bucket key + representative (bucket-start) date for a given point,
 * relative to the series' own first date — needed for "28 ngày" buckets,
 * which chain from the start of the selected range rather than a calendar
 * boundary.
 */
function bucketFor(
  iso: string,
  granularity: TrendGranularity,
  seriesStart: Date,
): { key: string; date: string } {
  const date = new Date(`${iso}T00:00:00Z`);

  switch (granularity) {
    case "day":
      return { key: iso, date: iso };
    case "week": {
      const start = isoWeekStart(date);
      const key = toIsoDate(start);
      return { key, date: key };
    }
    case "28d": {
      const daysSinceStart = Math.floor(
        (date.getTime() - seriesStart.getTime()) / 86_400_000,
      );
      const bucketIndex = Math.floor(daysSinceStart / 28);
      const start = new Date(seriesStart);
      start.setUTCDate(start.getUTCDate() + bucketIndex * 28);
      const key = `28d-${bucketIndex}`;
      return { key, date: toIsoDate(start) };
    }
    case "month": {
      const key = iso.slice(0, 7); // YYYY-MM
      const start = `${key}-01`;
      return { key, date: start };
    }
    case "quarter": {
      const year = date.getUTCFullYear();
      const quarter = Math.floor(date.getUTCMonth() / 3);
      const key = `${year}-Q${quarter + 1}`;
      const start = new Date(Date.UTC(year, quarter * 3, 1));
      return { key, date: toIsoDate(start) };
    }
  }
}

type NumericKeys<T> = {
  [K in keyof T]: T[K] extends number ? K : never;
}[keyof T];

/**
 * Buckets `points` (must be sorted ascending by `date`, as every trend series
 * in this app already is) by `granularity`, and lets the caller recompute any
 * derived field (e.g. net = newFollowers - unfollows) from the bucketed
 * values.
 *
 * `mode`:
 * - "sum": additive counters (impressions, new followers, spam reports…).
 * - "avg": ratios, where a bucket total wouldn't mean anything (ER%).
 * - "max": unique-people counts (reach and its organic/paid/viral splits).
 *   A person is only ever counted once *within* a day, but the same person
 *   can show up on several different days — summing those days would count
 *   them again for each one. We don't have the per-user data to dedupe
 *   across days, so the busiest single day in the bucket is the best honest
 *   stand-in: a real observed number, never an inflated one.
 */
export function aggregateTrend<
  T extends { date: string },
  K extends NumericKeys<T> & string,
>(
  points: T[],
  granularity: TrendGranularity,
  fields: readonly K[],
  mode: "sum" | "avg" | "max",
  recompute?: (bucket: Pick<T, K> & { date: string }) => T,
): T[] {
  if (granularity === "day" || points.length === 0) return points;

  const seriesStart = new Date(`${points[0].date}T00:00:00Z`);
  const buckets = new Map<
    string,
    { date: string; values: Record<K, number>; count: number }
  >();

  for (const point of points) {
    const { key, date } = bucketFor(point.date, granularity, seriesStart);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        date,
        values: Object.fromEntries(
          fields.map((field) => [field, mode === "max" ? -Infinity : 0]),
        ) as Record<K, number>,
        count: 0,
      };
      buckets.set(key, bucket);
    }
    for (const field of fields) {
      const value = point[field] as unknown as number;
      bucket.values[field] =
        mode === "max" ? Math.max(bucket.values[field], value) : bucket.values[field] + value;
    }
    bucket.count += 1;
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((bucket) => {
      const values = Object.fromEntries(
        fields.map((field) => [
          field,
          mode === "avg" ? bucket.values[field] / bucket.count : bucket.values[field],
        ]),
      ) as Pick<T, K>;
      const merged = { ...values, date: bucket.date } as Pick<T, K> & { date: string };
      return recompute ? recompute(merged) : ({ ...merged } as T);
    });
}

/** Human label for a bucket's representative date, tailored per granularity. */
export function formatTrendLabel(iso: string, granularity: TrendGranularity): string {
  const date = new Date(`${iso}T00:00:00Z`);
  switch (granularity) {
    case "day":
      return `${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
    case "week":
      return `${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
    case "28d":
      return `${date.getUTCDate()}/${date.getUTCMonth() + 1}`;
    case "month":
      return `Th${date.getUTCMonth() + 1}/${String(date.getUTCFullYear()).slice(2)}`;
    case "quarter": {
      const quarter = Math.floor(date.getUTCMonth() / 3) + 1;
      return `Q${quarter}/${String(date.getUTCFullYear()).slice(2)}`;
    }
  }
}
