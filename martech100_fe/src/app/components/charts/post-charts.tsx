"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { useTranslations } from "next-intl";
import type { ReactionBreakdown, VideoMetric } from "@/types/insights";
import {
  AXIS_PROPS,
  ChartCard,
  DataTable,
  GRID_PROPS,
  SERIES,
  TooltipCard,
  formatNumber,
} from "./chart-kit";

const REACTION_LABELS: { key: keyof ReactionBreakdown; label: string; emoji: string }[] = [
  { key: "like", label: "Like", emoji: "👍" },
  { key: "love", label: "Love", emoji: "❤️" },
  { key: "haha", label: "Haha", emoji: "😆" },
  { key: "wow", label: "Wow", emoji: "😮" },
  { key: "sad", label: "Sad", emoji: "😢" },
  { key: "angry", label: "Angry", emoji: "😡" },
];

/**
 * Reaction mix.
 *
 * One measure (count) across nominal categories, so every bar is ONE colour —
 * a darker-where-bigger ramp would double-encode the bar length as hue and
 * burn the only free channel on information the chart already shows.
 */
export function ReactionBreakdownChart({
  reactions,
  total,
}: {
  reactions: ReactionBreakdown;
  total: number;
}) {
  const t = useTranslations("components.postCharts");
  const data = REACTION_LABELS.map((item) => ({
    name: `${item.emoji} ${item.label}`,
    label: item.label,
    value: reactions[item.key],
    share: total > 0 ? (reactions[item.key] / total) * 100 : 0,
  }));

  return (
    <ChartCard
      title={t("reactionBreakdown.title")}
      description={t("reactionBreakdown.description", { count: formatNumber(total) })}
      table={
        <DataTable
          headers={[t("reactionBreakdown.headerReaction"), t("reactionBreakdown.headerCount"), t("reactionBreakdown.headerShare")]}
          rows={data.map((row) => [
            row.label,
            formatNumber(row.value),
            `${row.share.toFixed(1)}%`,
          ])}
        />
      }
    >
      <ResponsiveContainer width="100%" height={240}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 52, left: 8, bottom: 0 }}
        >
          <CartesianGrid {...GRID_PROPS} vertical horizontal={false} />
          <XAxis type="number" tickFormatter={formatNumber} hide />
          <YAxis
            type="category"
            dataKey="name"
            width={92}
            {...AXIS_PROPS}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--chart-grid)", fillOpacity: 0.45 }}
            content={({ active, payload }: TooltipContentProps) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as (typeof data)[number];
              return (
                <TooltipCard
                  title={row.label}
                  rows={[
                    { name: t("reactionBreakdown.tooltipCount"), value: formatNumber(row.value), color: SERIES.s1 },
                    { name: t("reactionBreakdown.tooltipShare"), value: `${row.share.toFixed(1)}%`, color: SERIES.s1 },
                  ]}
                />
              );
            }}
          />
          <Bar
            dataKey="value"
            fill={SERIES.s1}
            maxBarSize={18}
            radius={[0, 4, 4, 0]}
            // Direct value label at the bar tip; outside the bar so it is
            // never clipped by a short one.
            label={{
              position: "right",
              formatter: (value: unknown) => formatNumber(Number(value ?? 0)),
              fill: "var(--chart-ink-muted)",
              fontSize: 11,
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/**
 * Audience-retention curve: share of the starting audience still watching at
 * each second. One series, so no legend box — the title names it.
 */
export function VideoRetentionChart({ video }: { video: VideoMetric }) {
  const t = useTranslations("components.postCharts");
  const data = video.retentionCurve;

  return (
    <ChartCard
      title={t("videoRetention.title")}
      description={t("videoRetention.description", { duration: video.durationSeconds })}
      table={
        <DataTable
          headers={[t("videoRetention.headerSecond"), t("videoRetention.headerRemaining")]}
          rows={data.map((row) => [`${row.second}s`, `${row.retentionPercent}%`])}
        />
      }
    >
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 6, right: 12, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="fillRetention" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES.s1} stopOpacity={0.16} />
              <stop offset="100%" stopColor={SERIES.s1} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid {...GRID_PROPS} />
          {/*
            A numeric (not categorical) x-axis: seconds are a continuous
            scale, and ReferenceLine x={avgWatchTime} only lands correctly
            when the axis can place an arbitrary value between samples.
          */}
          <XAxis
            dataKey="second"
            type="number"
            domain={[0, video.durationSeconds]}
            tickFormatter={(value: number) => `${value}s`}
            interval="preserveStartEnd"
            minTickGap={28}
            {...AXIS_PROPS}
          />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(value: number) => `${value}%`}
            width={56}
            {...AXIS_PROPS}
          />
          {/* Where the average viewer stops — the number people act on. */}
          <ReferenceLine
            x={video.avgWatchTimeSeconds}
            stroke="var(--series-2)"
            strokeWidth={2}
            label={{
              value: t("videoRetention.avgLabel", { seconds: video.avgWatchTimeSeconds }),
              position: "insideTopRight",
              fill: "var(--chart-ink-muted)",
              fontSize: 11,
            }}
          />
          <Tooltip
            cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
            content={({ active, payload, label }: TooltipContentProps) => {
              if (!active || !payload?.length) return null;
              return (
                <TooltipCard
                  title={t("videoRetention.tooltipSecond", { second: label ?? 0 })}
                  rows={[
                    {
                      name: t("videoRetention.tooltipRemaining"),
                      value: `${Number(payload[0]?.value ?? 0).toFixed(1)}%`,
                      color: SERIES.s1,
                    },
                  ]}
                />
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="retentionPercent"
            stroke={SERIES.s1}
            strokeWidth={2}
            fill="url(#fillRetention)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
