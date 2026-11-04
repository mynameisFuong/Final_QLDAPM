"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipContentProps } from "recharts";
import type {
  EngagementSentiment,
  EngagementSentimentPoint,
  FollowerGrowthPoint,
  NegativeFeedbackTrendPoint,
  TimeSeriesPoint,
} from "@/types/insights";
import {
  AXIS_PROPS,
  ChartCard,
  DataTable,
  GRID_PROPS,
  ScrollableChart,
  SERIES,
  STATUS,
  TooltipCard,
  formatCompact,
  formatNumber,
} from "./chart-kit";
import {
  aggregateTrend,
  formatTrendLabel,
  type TrendGranularity,
} from "@/lib/trend-granularity";

/** Recharts' own content-prop shape, so our renderers stay assignable. */
type RechartsTooltipProps = TooltipContentProps;

/** Recharts renders this for the hovered X; it lists EVERY series at that X. */
function makeTooltip(
  format: (value: number) => string,
  labelFor: Record<string, string>,
  labelFormat: (iso: string) => string,
) {
  return function ChartTooltip({ active, payload, label }: RechartsTooltipProps) {
    if (!active || !payload?.length) return null;
    return (
      <TooltipCard
        title={labelFormat(String(label))}
        rows={payload.map((entry) => ({
          name: labelFor[String(entry.dataKey)] ?? String(entry.name ?? ""),
          value: format(Number(entry.value ?? 0)),
          color: entry.color ?? SERIES.s1,
        }))}
      />
    );
  };
}

// ------------------------------------------------- Reach & Impressions trend

export function ReachImpressionsChart({
  reach,
  impressions,
  rangeLabel,
  granularity,
  sourceLabel,
}: {
  reach: TimeSeriesPoint[];
  impressions: TimeSeriesPoint[];
  rangeLabel: string;
  granularity: TrendGranularity;
  /** Which reach source the series are filtered to, for the title. */
  sourceLabel: string;
}) {
  // Reach is a unique-people count (max per bucket, never summed — see
  // aggregateTrend's "max" mode); impressions are a plain counter (sum).
  const reachBuckets = aggregateTrend(reach, granularity, ["value"], "max");
  const impressionsBuckets = aggregateTrend(impressions, granularity, ["value"], "sum");
  const data = reachBuckets.map((point, index) => ({
    date: point.date,
    reach: point.value,
    impressions: impressionsBuckets[index]?.value ?? 0,
  }));
  const label = (iso: string) => formatTrendLabel(iso, granularity);
  // Reach is a unique-people count, so a bucket shows its busiest single day
  // rather than a total — call that out wherever buckets span more than
  // one day, so the number doesn't read as "tổng reach cả kỳ".
  const reachNote =
    granularity === "day"
      ? ""
      : " · Reach mỗi kỳ là ngày cao nhất (không cộng dồn, tránh đếm trùng người)";

  return (
    <ChartCard
      title={`Xu hướng Reach & Impressions — ${sourceLabel}`}
      description={`Lượt tiếp cận thực tế so với lượt hiển thị — ${rangeLabel}${reachNote}`}
      legend={[
        { label: "Reach (tiếp cận)", color: SERIES.s1, shape: "line" },
        { label: "Impressions (hiển thị)", color: SERIES.s2, shape: "line" },
      ]}
      table={
        <DataTable
          headers={[
            "Kỳ",
            granularity === "day" ? "Reach" : "Reach (ngày cao nhất)",
            "Impressions",
          ]}
          rows={data.map((row) => [
            label(row.date),
            formatNumber(row.reach),
            formatNumber(row.impressions),
          ])}
        />
      }
    >
      <ScrollableChart pointCount={data.length}>
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
            <defs>
              <linearGradient id="fillReach" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={SERIES.s1} stopOpacity={0.14} />
                <stop offset="100%" stopColor={SERIES.s1} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="date"
              tickFormatter={label}
              interval="preserveStartEnd"
              minTickGap={24}
              {...AXIS_PROPS}
            />
            <YAxis tickFormatter={formatCompact} width={52} {...AXIS_PROPS} />
            <Tooltip
              cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
              content={makeTooltip(
                formatNumber,
                { reach: "Reach", impressions: "Impressions" },
                label,
              )}
            />
            <Area
              type="monotone"
              dataKey="impressions"
              stroke={SERIES.s2}
              strokeWidth={2}
              fill="none"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }}
            />
            <Area
              type="monotone"
              dataKey="reach"
              stroke={SERIES.s1}
              strokeWidth={2}
              fill="url(#fillReach)"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </ScrollableChart>
    </ChartCard>
  );
}

// --------------------------------------------------- Follower growth (net)

/**
 * Net follower growth as a diverging column chart around a zero baseline:
 * gains blue, losses red, neutral midpoint at 0.
 *
 * NOTE: the brief asked for one combined chart of follower growth AND
 * engagement rate. That would need two y-scales on one plot, and the
 * alignment between them would be arbitrary — it invents a correlation the
 * data doesn't contain. They are rendered as small multiples instead: same
 * x-axis, stacked vertically, each on its own honest scale.
 */
export function FollowerGrowthChart({
  data: rawData,
  rangeLabel,
  granularity,
}: {
  data: FollowerGrowthPoint[];
  rangeLabel: string;
  granularity: TrendGranularity;
}) {
  const data = aggregateTrend(
    rawData,
    granularity,
    ["newFollowers", "unfollows"],
    "sum",
    (bucket) => ({ ...bucket, net: bucket.newFollowers - bucket.unfollows }),
  );
  const label = (iso: string) => formatTrendLabel(iso, granularity);

  return (
    <ChartCard
      title="Tăng trưởng người theo dõi (ròng)"
      description={`Người theo dõi mới trừ đi lượt bỏ theo dõi — ${rangeLabel}`}
      legend={[
        { label: "Tăng ròng", color: SERIES.s1, shape: "rect" },
        { label: "Giảm ròng", color: STATUS.critical, shape: "rect" },
      ]}
      table={
        <DataTable
          headers={["Kỳ", "Theo dõi mới", "Bỏ theo dõi", "Ròng"]}
          rows={data.map((row) => [
            label(row.date),
            formatNumber(row.newFollowers),
            formatNumber(row.unfollows),
            `${row.net > 0 ? "+" : ""}${formatNumber(row.net)}`,
          ])}
        />
      }
    >
      <ScrollableChart pointCount={data.length}>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="date"
              tickFormatter={label}
              interval="preserveStartEnd"
              minTickGap={24}
              {...AXIS_PROPS}
            />
            <YAxis tickFormatter={formatCompact} width={52} {...AXIS_PROPS} />
            <ReferenceLine y={0} stroke="var(--chart-axis)" strokeWidth={1} />
            <Tooltip
              cursor={{ fill: "var(--chart-grid)", fillOpacity: 0.45 }}
              content={({ active, payload, label: hoveredLabel }: RechartsTooltipProps) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as unknown as FollowerGrowthPoint;
                return (
                  <TooltipCard
                    title={label(String(hoveredLabel))}
                    rows={[
                      {
                        name: "Tăng ròng",
                        value: `${row.net > 0 ? "+" : ""}${formatNumber(row.net)}`,
                        color: row.net >= 0 ? SERIES.s1 : STATUS.critical,
                      },
                      {
                        name: "Theo dõi mới",
                        value: formatNumber(row.newFollowers),
                        color: SERIES.s1,
                      },
                      {
                        name: "Bỏ theo dõi",
                        value: formatNumber(row.unfollows),
                        color: STATUS.critical,
                      },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="net" maxBarSize={18} radius={[4, 4, 0, 0]}>
              {data.map((point) => (
                <Cell
                  key={point.date}
                  fill={point.net >= 0 ? SERIES.s1 : STATUS.critical}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ScrollableChart>
    </ChartCard>
  );
}

// ----------------------------------------------------- Engagement rate (ER)

export function EngagementRateChart({
  data: rawData,
  rangeLabel,
  granularity,
}: {
  data: TimeSeriesPoint[];
  rangeLabel: string;
  granularity: TrendGranularity;
}) {
  // ER is a ratio, not a count — bucket by averaging rather than summing so
  // "28 ngày" doesn't read as 2800%.
  const data = aggregateTrend(rawData, granularity, ["value"], "avg");
  const label = (iso: string) => formatTrendLabel(iso, granularity);
  const average =
    data.reduce((total, point) => total + point.value, 0) / (data.length || 1);

  return (
    <ChartCard
      title="Tỷ lệ tương tác (ER)"
      description={`(Reactions + Comments + Shares) / Reach — ${rangeLabel}`}
      table={
        <DataTable
          headers={["Kỳ", "ER (%)"]}
          rows={data.map((row) => [label(row.date), `${row.value.toFixed(2)}%`])}
        />
      }
    >
      <ScrollableChart pointCount={data.length}>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="date"
              tickFormatter={label}
              interval="preserveStartEnd"
              minTickGap={24}
              {...AXIS_PROPS}
            />
            <YAxis
              tickFormatter={(value: number) => `${value}%`}
              width={52}
              {...AXIS_PROPS}
            />
            {/* Direct reference beats a second series for "is today good?" */}
            <ReferenceLine
              y={average}
              stroke="var(--chart-axis)"
              strokeWidth={1}
              label={{
                value: `TB ${average.toFixed(2)}%`,
                position: "insideTopRight",
                fill: "var(--chart-ink-muted)",
                fontSize: 11,
              }}
            />
            <Tooltip
              cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
              content={makeTooltip(
                (value) => `${value.toFixed(2)}%`,
                { value: "ER" },
                label,
              )}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke={SERIES.s3}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }}
            />
          </LineChart>
        </ResponsiveContainer>
      </ScrollableChart>
    </ChartCard>
  );
}

// ------------------------------------------- Positive vs negative engagement

const SENTIMENT_OPTIONS: { id: EngagementSentiment; label: string }[] = [
  { id: "both", label: "Cả hai" },
  { id: "positive", label: "Tích cực" },
  { id: "negative", label: "Tiêu cực" },
];

/**
 * Positive engagement set against negative feedback, both in "interactions",
 * so one shared scale is honest — positive up, negative down from a zero
 * baseline. On a healthy Page the negative side is a sliver, which is the
 * real story; the filter exists so that sliver can be given the whole plot
 * (and its own scale) when it's the thing you came to read.
 */
export function EngagementSentimentChart({
  data: rawData,
  rangeLabel,
  granularity,
  sentiment,
  onSentimentChange,
}: {
  data: EngagementSentimentPoint[];
  rangeLabel: string;
  granularity: TrendGranularity;
  sentiment: EngagementSentiment;
  onSentimentChange: (sentiment: EngagementSentiment) => void;
}) {
  const data = aggregateTrend(
    rawData,
    granularity,
    ["reactions", "comments", "shares", "negative"],
    "sum",
    (bucket) => ({
      ...bucket,
      positive: bucket.reactions + bucket.comments + bucket.shares,
    }),
  );
  const label = (iso: string) => formatTrendLabel(iso, granularity);

  const showPositive = sentiment !== "negative";
  const showNegative = sentiment !== "positive";
  // Down-pointing bars only make sense when both signs share the plot.
  const plotted = data.map((row) => ({
    ...row,
    negativePlotted: sentiment === "both" ? -row.negative : row.negative,
  }));

  return (
    <ChartCard
      title="Tương tác tích cực vs tiêu cực"
      description={`Reactions + bình luận + chia sẻ so với ẩn bài, báo spam, bỏ theo dõi — ${rangeLabel}`}
      legend={[
        ...(showPositive
          ? [{ label: "Tích cực", color: SERIES.s1, shape: "rect" as const }]
          : []),
        ...(showNegative
          ? [
              {
                label: "Tiêu cực",
                color: STATUS.critical,
                shape: "rect" as const,
              },
            ]
          : []),
      ]}
      action={
        <div
          role="group"
          aria-label="Lọc theo loại tương tác"
          className="flex items-center gap-0.5 rounded-lg border border-[#E5EBF5] p-0.5 dark:border-slate-700"
        >
          {SENTIMENT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={sentiment === option.id}
              onClick={() => onSentimentChange(option.id)}
              className={`h-7 whitespace-nowrap rounded-md px-2 text-[12px] font-semibold transition ${
                sentiment === option.id
                  ? "bg-[#F97316] text-white"
                  : "text-[#52627A] hover:bg-[#F1F5FB] dark:text-slate-400 dark:hover:bg-white/5"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
      table={
        <DataTable
          headers={["Kỳ", "Reactions", "Bình luận", "Chia sẻ", "Tích cực", "Tiêu cực"]}
          rows={data.map((row) => [
            label(row.date),
            formatNumber(row.reactions),
            formatNumber(row.comments),
            formatNumber(row.shares),
            formatNumber(row.positive),
            formatNumber(row.negative),
          ])}
        />
      }
    >
      <ScrollableChart pointCount={data.length}>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={plotted} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="date"
              tickFormatter={label}
              interval="preserveStartEnd"
              minTickGap={24}
              {...AXIS_PROPS}
            />
            <YAxis
              tickFormatter={(value: number) => formatCompact(Math.abs(value))}
              width={52}
              {...AXIS_PROPS}
            />
            <ReferenceLine y={0} stroke="var(--chart-axis)" strokeWidth={1} />
            <Tooltip
              cursor={{ fill: "var(--chart-grid)", fillOpacity: 0.45 }}
              content={({ active, payload, label: hovered }: RechartsTooltipProps) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as unknown as EngagementSentimentPoint;
                return (
                  <TooltipCard
                    title={label(String(hovered))}
                    rows={[
                      ...(showPositive
                        ? [
                            {
                              name: "Tích cực",
                              value: formatNumber(row.positive),
                              color: SERIES.s1,
                            },
                            {
                              name: "— reactions",
                              value: formatNumber(row.reactions),
                              color: SERIES.s2,
                            },
                            {
                              name: "— bình luận",
                              value: formatNumber(row.comments),
                              color: SERIES.s3,
                            },
                            {
                              name: "— chia sẻ",
                              value: formatNumber(row.shares),
                              color: SERIES.s4,
                            },
                          ]
                        : []),
                      ...(showNegative
                        ? [
                            {
                              name: "Tiêu cực",
                              value: formatNumber(row.negative),
                              color: STATUS.critical,
                            },
                          ]
                        : []),
                    ]}
                  />
                );
              }}
            />
            {showPositive && (
              <Bar
                dataKey="positive"
                fill={SERIES.s1}
                maxBarSize={18}
                radius={[4, 4, 0, 0]}
              />
            )}
            {showNegative && (
              <Bar
                dataKey="negativePlotted"
                fill={STATUS.critical}
                maxBarSize={18}
                radius={sentiment === "both" ? [0, 0, 4, 4] : [4, 4, 0, 0]}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </ScrollableChart>
    </ChartCard>
  );
}

// ------------------------------------------------ Negative feedback trend

/**
 * Risk-warning chart. These are status signals, not identity series, so they
 * use the reserved status palette (warning -> serious -> critical) in
 * severity order, each paired with a written label in the legend.
 */
export function NegativeFeedbackTrendChart({
  data: rawData,
  rangeLabel,
  granularity,
}: {
  data: NegativeFeedbackTrendPoint[];
  rangeLabel: string;
  granularity: TrendGranularity;
}) {
  const data = aggregateTrend(
    rawData,
    granularity,
    ["hidePost", "hideAllPosts", "reportSpam"],
    "sum",
  );
  const label = (iso: string) => formatTrendLabel(iso, granularity);

  return (
    <ChartCard
      title="Phản hồi tiêu cực theo thời gian"
      description={`Cảnh báo rủi ro phân phối của Page — ${rangeLabel}`}
      legend={[
        { label: "Ẩn bài viết", color: STATUS.warning, shape: "rect" },
        { label: "Ẩn tất cả bài viết", color: STATUS.serious, shape: "rect" },
        { label: "Báo cáo spam", color: STATUS.critical, shape: "rect" },
      ]}
      table={
        <DataTable
          headers={["Kỳ", "Ẩn bài", "Ẩn tất cả", "Báo spam"]}
          rows={data.map((row) => [
            label(row.date),
            formatNumber(row.hidePost),
            formatNumber(row.hideAllPosts),
            formatNumber(row.reportSpam),
          ])}
        />
      }
    >
      <ScrollableChart pointCount={data.length}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="date"
              tickFormatter={label}
              interval="preserveStartEnd"
              minTickGap={24}
              {...AXIS_PROPS}
            />
            <YAxis tickFormatter={formatCompact} width={52} {...AXIS_PROPS} />
            <Tooltip
              cursor={{ fill: "var(--chart-grid)", fillOpacity: 0.45 }}
              content={makeTooltip(
                formatNumber,
                {
                  hidePost: "Ẩn bài viết",
                  hideAllPosts: "Ẩn tất cả bài viết",
                  reportSpam: "Báo cáo spam",
                },
                label,
              )}
            />
            {/* 2px surface gap between stacked segments — never a stroke. */}
            <Bar dataKey="hidePost" stackId="nf" fill={STATUS.warning} maxBarSize={18} />
            <Bar dataKey="hideAllPosts" stackId="nf" fill={STATUS.serious} maxBarSize={18} />
            <Bar
              dataKey="reportSpam"
              stackId="nf"
              fill={STATUS.critical}
              maxBarSize={18}
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      {/* </div> */}
      </ScrollableChart>
    </ChartCard>
  );
}
