"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { BarChart3 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatVideoCompact,
  formatVideoDate,
  formatVideoNumber,
} from "@/app/workspace/video-shared";
import type { TopContent } from "./report-filters";
import { addCalendarDays, vietnamDay } from "./report-date-range";
import { videoPanel, videoUi } from "../workspace-ui";

type Metric = "views" | "interactions" | "comments" | "videos";

const METRIC_META: Record<Metric, { color: string }> = {
  views: { color: "#2563EB" },
  interactions: { color: "#E11D48" },
  comments: { color: "#8B5CF6" },
  videos: { color: "#10B981" },
};

const AXIS_TICK = {
  fontFamily: "inherit",
  fontSize: 11,
  fontWeight: 500,
  fill: "#64748B",
};

const TOOLTIP_CONTENT_STYLE = {
  borderRadius: 12,
  border: "1px solid rgba(120,160,220,0.22)",
  background: "#0F1E36",
  color: "#EEF4FC",
  fontFamily: "inherit",
  fontSize: 12,
  padding: "8px 12px",
  boxShadow: "0 12px 28px rgba(15, 23, 42, 0.28)",
};

const TOOLTIP_LABEL_STYLE = {
  color: "#94A3B8",
  fontWeight: 600,
  marginBottom: 4,
};

const TOOLTIP_ITEM_STYLE = {
  color: "#F8FAFC",
  fontWeight: 600,
  padding: 0,
};

export function ReportTrendWidgets({
  content,
  from,
  to,
  loading,
  metric,
  onMetric,
}: {
  content: TopContent[];
  from: string;
  to: string;
  loading: boolean;
  metric: Metric;
  onMetric: (metric: Metric) => void;
}) {
  const t = useTranslations("workspaceTiktok.unified");

  const daily = useMemo(() => {
    const count =
      Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    const rows = Array.from(
      { length: Math.max(0, Math.min(count, 366)) },
      (_, i) => ({
        date: addCalendarDays(from, i),
        views: 0,
        interactions: 0,
        comments: 0,
        videos: 0,
      }),
    );
    const byDay = new Map(rows.map((row) => [row.date, row]));
    for (const item of content) {
      if (!item.publishedAt) continue;
      const row = byDay.get(vietnamDay(new Date(item.publishedAt)));
      if (row) {
        row.views += item.views ?? 0;
        row.interactions += item.interactions;
        row.comments += item.comments;
        row.videos++;
      }
    }
    return rows;
  }, [content, from, to]);

  const distribution = useMemo(
    () =>
      (["likes", "comments", "shares"] as const).map((key, i) => ({
        name: t(key === "comments" ? "commentsMetric" : key),
        value: content.reduce((sum, item) => sum + item[key], 0),
        color: ["#2563EB", "#8B5CF6", "#14B8A6"][i],
      })),
    [content, t],
  );

  const totalInteractions = useMemo(
    () => distribution.reduce((sum, row) => sum + row.value, 0),
    [distribution],
  );

  const metricLabel = (key: Metric) =>
    t(
      key === "videos"
        ? "videosMetric"
        : key === "comments"
          ? "commentsMetric"
          : key,
    );

  const activeColor = METRIC_META[metric].color;

  return (
    <section className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
      <article className={`min-w-0 ${videoPanel}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
              {t("trend")}
            </h2>
            <p suppressHydrationWarning className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
              {t("trendNotice")} · {formatVideoDate(from)} –{" "}
              {formatVideoDate(to)}
            </p>
          </div>
          <div
            className={`inline-flex flex-wrap rounded-xl p-0.5 ${videoUi.inset}`}
            role="group"
            aria-label={t("trend")}
          >
            {(["views", "interactions", "comments", "videos"] as const).map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={metric === key}
                  onClick={() => onMetric(key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    metric === key
                      ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
                      : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
                  }`}
                >
                  {metricLabel(key)}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="mt-5 h-72 w-full">
          {loading ? (
            <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
          ) : !content.length ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#DCE4F0] text-center dark:border-[rgba(120,160,220,0.2)]">
              <BarChart3 className={`h-8 w-8 ${videoUi.textMuted}`} />
              <p className={`text-sm font-medium ${videoUi.textSecondary}`}>
                {t("empty")}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={daily}
                margin={{ top: 14, right: 12, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id={`tt-report-${metric}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor={activeColor}
                      stopOpacity={0.26}
                    />
                    <stop
                      offset="100%"
                      stopColor={activeColor}
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="rgba(148,163,184,0.18)"
                  strokeDasharray="4 6"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value: string) =>
                    value.slice(5).split("-").reverse().join("/")
                  }
                  tick={AXIS_TICK}
                  minTickGap={22}
                  axisLine={false}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  width={54}
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                  tickFormatter={(value) => formatVideoCompact(Number(value))}
                />
                <Tooltip
                  contentStyle={TOOLTIP_CONTENT_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  formatter={(value) => [
                    formatVideoNumber(Number(value ?? 0)),
                    metricLabel(metric),
                  ]}
                  labelFormatter={(value) =>
                    String(value).split("-").reverse().join("/")
                  }
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey={metric}
                  name={metricLabel(metric)}
                  stroke={activeColor}
                  strokeWidth={2.5}
                  fill={`url(#tt-report-${metric})`}
                  activeDot={{ r: 5, strokeWidth: 2, stroke: "#FFFFFF" }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </article>

      <article className={`min-w-0 ${videoPanel}`}>
        <div>
          <h2 className={`text-[15px] font-bold ${videoUi.textPrimary}`}>
            {t("distribution")}
          </h2>
          <p suppressHydrationWarning className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
            {formatVideoDate(from)} – {formatVideoDate(to)}
          </p>
        </div>

        <div className="relative mt-4 h-52 w-full">
          {loading ? (
            <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]" />
          ) : totalInteractions > 0 ? (
            <>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    isAnimationActive={false}
                    data={distribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="64%"
                    outerRadius="88%"
                    paddingAngle={3}
                    cornerRadius={6}
                    stroke="none"
                  >
                    {distribution.map((row) => (
                      <Cell key={row.name} fill={row.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                    labelStyle={TOOLTIP_LABEL_STYLE}
                    itemStyle={TOOLTIP_ITEM_STYLE}
                    formatter={(value, name) => [
                      formatVideoNumber(Number(value ?? 0)),
                      String(name ?? ""),
                    ]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span
                  className={`text-xl font-bold leading-tight tabular-nums ${videoUi.textPrimary}`}
                >
                  {formatVideoCompact(totalInteractions)}
                </span>
                <span className={`mt-0.5 text-[11px] font-medium ${videoUi.textMuted}`}>
                  {t("interactions")}
                </span>
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#DCE4F0] text-center dark:border-[rgba(120,160,220,0.2)]">
              <BarChart3 className={`h-7 w-7 ${videoUi.textMuted}`} />
              <p className={`text-xs font-medium ${videoUi.textSecondary}`}>
                {t("empty")}
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 space-y-3">
          {distribution.map((row) => {
            const pct =
              totalInteractions > 0
                ? (row.value / totalInteractions) * 100
                : 0;
            return (
              <div key={row.name}>
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-2 font-medium ${videoUi.textSecondary}`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                      aria-hidden="true"
                    />
                    {row.name}
                  </span>
                  <span className={`font-semibold tabular-nums ${videoUi.textPrimary}`}>
                    {formatVideoNumber(row.value)}{" "}
                    <span className={`font-medium ${videoUi.textMuted}`}>
                      ({pct.toFixed(1)}%)
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/[0.08]">
                  <div
                    className="h-full rounded-full transition-[width] duration-500"
                    style={{
                      width: row.value > 0 ? `${Math.max(4, pct)}%` : "0%",
                      backgroundColor: row.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </section>
  );
}
