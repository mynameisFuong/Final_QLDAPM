"use client";

import { useTranslations } from "next-intl";
import { Calendar, ChevronDown } from "lucide-react";
import { todayIsoDate, videoUi, type VideoPeriodValue } from "./video-tokens";

export function VideoPeriodFilter({
  period,
  from,
  to,
  includeAll = false,
  onPeriodChange,
  onFromChange,
  onToChange,
  labels,
}: {
  period: VideoPeriodValue;
  from: string;
  to: string;
  includeAll?: boolean;
  onPeriodChange: (next: VideoPeriodValue) => void;
  onFromChange: (next: string) => void;
  onToChange: (next: string) => void;
  labels?: {
    ariaLabel?: string;
    all?: string;
    days7?: string;
    days30?: string;
    days90?: string;
    custom?: string;
    from?: string;
    to?: string;
  };
}) {
  const t = useTranslations("workspaceShared.video.period");
  const today = todayIsoDate();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <Calendar
          className={`pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${videoUi.textMuted}`}
          aria-hidden="true"
        />
        <select
          aria-label={labels?.ariaLabel ?? t("label")}
          value={period}
          onChange={(event) =>
            onPeriodChange(event.target.value as VideoPeriodValue)
          }
          className={`h-9 appearance-none pl-8 pr-8 text-xs font-semibold ${videoUi.input}`}
        >
          {includeAll && <option value="all">{labels?.all ?? t("all")}</option>}
          <option value="7">{labels?.days7 ?? t("days7")}</option>
          <option value="30">{labels?.days30 ?? t("days30")}</option>
          <option value="90">{labels?.days90 ?? t("days90")}</option>
          <option value="custom">{labels?.custom ?? t("custom")}</option>
        </select>
        <ChevronDown
          className={`pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${videoUi.textMuted}`}
          aria-hidden="true"
        />
      </div>

      {period === "custom" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            aria-label={labels?.from ?? t("from")}
            value={from}
            max={to || today}
            onChange={(event) => {
              const v = event.target.value;
              if (v && (!to || v <= to)) onFromChange(v);
            }}
            className={`h-9 px-2.5 text-xs ${videoUi.input}`}
          />
          <span className={`text-xs ${videoUi.textMuted}`}>–</span>
          <input
            type="date"
            aria-label={labels?.to ?? t("to")}
            value={to}
            min={from || undefined}
            max={today}
            onChange={(event) => {
              const v = event.target.value;
              if (v && (!from || v >= from) && v <= today) onToChange(v);
            }}
            className={`h-9 px-2.5 text-xs ${videoUi.input}`}
          />
        </div>
      )}
    </div>
  );
}
