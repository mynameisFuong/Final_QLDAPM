import { choiceFilterCodec, textFilterCodec } from "@/lib/use-url-filter-state";
import { addCalendarDays, vietnamDay } from "./reports/report-date-range";
export const periodCodec = choiceFilterCodec([
  "7",
  "30",
  "90",
  "custom",
] as const);
export const metricCodec = choiceFilterCodec([
  "views",
  "interactions",
  "comments",
  "videos",
] as const);
export function omitDefaultCodec<T extends string>(
  codec: {
    read: (params: URLSearchParams, key: string) => T | undefined;
    write: (params: URLSearchParams, key: string, value: T) => void;
  },
  defaultValue: T,
) {
  return {
    read: (params: URLSearchParams, key: string) => codec.read(params, key),
    write: (params: URLSearchParams, key: string, value: T) => {
      params.delete(key);
      if (value && value !== defaultValue) codec.write(params, key, value);
    },
  };
}
export type PeriodRange = {
  period: "7" | "30" | "90" | "custom";
  from: string;
  to: string;
};
export function periodRangeCodec(defaultPeriod: PeriodRange["period"] = "30") {
  const defaultTo = vietnamDay(new Date());
  const defaultFrom = addCalendarDays(defaultTo, -29);
  return {
    read: (params: URLSearchParams): PeriodRange | undefined => {
      const period = periodCodec.read(params, "period");
      const from = textFilterCodec.read(params, "from");
      const to = textFilterCodec.read(params, "to");
      if (!period && !from && !to) return undefined;
      return {
        period: period ?? defaultPeriod,
        from: from ?? defaultFrom,
        to: to ?? defaultTo,
      };
    },
    write: (params: URLSearchParams, _key: string, value: PeriodRange) => {
      params.delete("period");
      params.delete("from");
      params.delete("to");
      if (value.period !== defaultPeriod) params.set("period", value.period);
      if (value.period === "custom") {
        if (value.from) params.set("from", value.from);
        if (value.to) params.set("to", value.to);
      }
    },
  };
}
export const channelCodec = {
  read: (params: URLSearchParams, key: string) => params.get(key) || undefined,
  write: (params: URLSearchParams, key: string, value: string) => {
    params.delete(key);
    if (value !== "all") params.set(key, value);
  },
};
export { textFilterCodec };
export function videoRange(period: string, from: string, to: string) {
  const today = vietnamDay(new Date());
  return period === "custom"
    ? { from, to }
    : { from: addCalendarDays(today, 1 - Number(period)), to: today };
}
export function validRange(from: string, to: string) {
  const validDay = (day: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(`${day}T00:00:00Z`)) &&
    new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
  return (
    validDay(from) &&
    validDay(to) &&
    from <= to &&
    (Date.parse(to) - Date.parse(from)) / 86400000 < 366
  );
}
