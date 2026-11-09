"use client";

import { useMemo } from "react";
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TopContent } from "./report-filters";
import { summarizeChannels } from "./report-chart-data";
import { addCalendarDays, vietnamDay } from "./report-date-range";

const COLORS = [
  "#2563EB",
  "#8B5CF6",
  "#F59E0B",
  "#14B8A6",
  "#EC4899",
  "#64748B",
];
const numberFormat = new Intl.NumberFormat("vi-VN");

function formatDay(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year.slice(-2)}`;
}

type MetricTimelinePoint = {
  date: string;
  accountOpenId: string;
  views: number;
  comments: number;
  interactions: number;
};

export function ReportTrendWidgets({
  content,
  connectedTikTokAccounts,
  metricsTimeline,
  from,
  to,
  loading,
}: {
  content: TopContent[];
  connectedTikTokAccounts: Array<{ openId: string; displayName: string }>;
  metricsTimeline: MetricTimelinePoint[];
  from: string;
  to: string;
  loading: boolean;
}) {
  const { daily, channels } = useMemo(() => {
    const byDay = new Map<
      string,
      {
        date: string;
        views: number | null;
        interactions: number | null;
        comments: number | null;
        count: number;
      }
    >();
    const dayCount = Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    );
    for (let offset = 0; offset <= dayCount; offset++) {
      const date = addCalendarDays(from, offset);
      byDay.set(date, {
        date,
        views: null,
        interactions: null,
        comments: null,
        count: 0,
      });
    }

    const accountIds = new Set(
      connectedTikTokAccounts.map((account) => account.openId),
    );
    const visibleTimeline = metricsTimeline.filter((point) =>
      accountIds.has(point.accountOpenId),
    );
    for (const publishedDay of visibleTimeline) {
      const point = byDay.get(publishedDay.date);
      if (point) {
        point.views = (point.views ?? 0) + publishedDay.views;
        point.interactions =
          (point.interactions ?? 0) + publishedDay.interactions;
        point.comments = (point.comments ?? 0) + publishedDay.comments;
        point.count += 1;
      }
    }

    // Preserve the generic publish-day aggregation when no TikTok timeline
    // is available (for example, a report containing only Facebook content).
    if (visibleTimeline.length === 0) {
      for (const item of content) {
        const published = item.publishedAt ? new Date(item.publishedAt) : null;
        const key =
          published && !Number.isNaN(published.getTime())
            ? vietnamDay(published)
            : "";
        const point = byDay.get(key);
        if (point) {
          point.views = (point.views ?? 0) + (item.views ?? 0);
          point.interactions = (point.interactions ?? 0) + item.interactions;
          point.comments = (point.comments ?? 0) + item.comments;
          point.count += 1;
        }
      }
    }

    return {
      daily: [...byDay.values()],
      channels: summarizeChannels(content, connectedTikTokAccounts),
    };
  }, [content, connectedTikTokAccounts, from, metricsTimeline, to]);

  const hasContent = content.length > 0;
  const hasTikTok = content.some((item) => item.platform === "TikTok");
  const hasDatedContent = daily.some((row) => row.count > 0);
  const datedPointCount = daily.filter((row) => row.count > 0).length;
  const totalInteractions = channels.reduce(
    (sum, channel) => sum + channel.value,
    0,
  );

  return (
    <section
      className="mt-3.5 grid gap-3.5 xl:grid-cols-[minmax(0,1.65fr)_minmax(330px,0.9fr)]"
      aria-label="Biểu đồ báo cáo"
    >
      <article className="min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
        <h2 className="text-base font-bold text-[#17243D] dark:text-white">
          Xu hướng hoạt động
        </h2>
        <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-400">
          Số liệu hiện tại của video, tổng hợp theo {datedPointCount} ngày đăng
          thực tế từ {formatDay(from)} đến {formatDay(to)}.
        </p>
        <div className="mt-4 flex flex-wrap gap-4 text-xs text-[#71819A] dark:text-slate-400">
          {hasTikTok && (
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Lượt xem
              TikTok
            </span>
          )}
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-500" /> Tương
            tác
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-pink-500" /> Bình luận
          </span>
        </div>
        <div className="mt-5 h-[260px] w-full">
          {loading ? (
            <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          ) : hasDatedContent ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={daily}
                margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
              >
                <CartesianGrid
                  stroke="#E9EEF6"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDay}
                  tick={{ fill: "#8492A8", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  width={68}
                  tick={{ fill: "#8492A8", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  labelFormatter={(label) => formatDay(String(label))}
                  formatter={(value, name) => [
                    numberFormat.format(Number(value ?? 0)),
                    name === "views"
                      ? "Lượt xem TikTok"
                      : name === "comments"
                        ? "Bình luận"
                        : "Tương tác",
                  ]}
                />
                {hasTikTok && (
                  <Line
                    type="monotone"
                    connectNulls
                    dataKey="views"
                    name="views"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={
                      datedPointCount <= 31 ? { r: 3, strokeWidth: 2 } : false
                    }
                    activeDot={{ r: 4 }}
                  />
                )}
                <Line
                  type="monotone"
                  connectNulls
                  dataKey="interactions"
                  name="interactions"
                  stroke="#8B5CF6"
                  strokeWidth={2.5}
                  dot={datedPointCount <= 31 ? { r: 3, strokeWidth: 2 } : false}
                  activeDot={{ r: 4 }}
                />
                <Line
                  type="monotone"
                  connectNulls
                  dataKey="comments"
                  name="comments"
                  stroke="#EC4899"
                  strokeWidth={2.5}
                  dot={datedPointCount <= 31 ? { r: 3, strokeWidth: 2 } : false}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">
              Chưa có nội dung có ngày đăng trong kỳ này.
            </div>
          )}
        </div>
      </article>

      <article className="min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
        <h2 className="text-base font-bold text-[#17243D] dark:text-white">
          Phân bổ theo kênh
        </h2>
        <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-400">
          Tỷ trọng tương tác của nội dung khớp bộ lọc.
        </p>
        {loading ? (
          <div className="mt-5 h-[220px] animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        ) : channels.length > 0 ? (
          <>
            <div className="relative mt-3 h-[220px]">
              {totalInteractions > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={channels}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={65}
                      outerRadius={92}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {channels.map((channel, index) => (
                        <Cell
                          key={channel.id}
                          fill={COLORS[index % COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) =>
                        numberFormat.format(Number(value ?? 0))
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="absolute left-1/2 top-1/2 h-[184px] w-[184px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[27px] border-slate-200 dark:border-slate-700" />
              )}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <strong className="text-xl text-[#17243D] dark:text-white">
                  {numberFormat.format(totalInteractions)}
                </strong>
                <span className="text-xs text-[#8492A8]">tương tác</span>
              </div>
            </div>
            <div className="space-y-2">
              {channels.map((channel, index) => (
                <div
                  key={channel.id}
                  className="flex items-start justify-between gap-3 text-xs"
                >
                  <span className="flex min-w-0 items-start gap-2 text-[#65748D] dark:text-slate-400">
                    <span
                      className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          channel.value > 0
                            ? COLORS[index % COLORS.length]
                            : "#94A3B8",
                      }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate">
                        {channel.name}
                        {channel.platform === "Facebook" ? " · Facebook" : ""}
                      </span>
                      {channel.contentCount === 0 && (
                        <span className="block text-[11px] text-[#8492A8] dark:text-slate-500">
                          Chưa có nội dung khớp bộ lọc
                        </span>
                      )}
                    </span>
                  </span>
                  <strong className="shrink-0 text-[#34465F] dark:text-slate-200">
                    {numberFormat.format(channel.value)}
                  </strong>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="mt-5 flex h-[220px] items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">
            {hasContent
              ? "Nội dung chưa có tương tác để phân bổ."
              : "Chưa có kênh hoặc nội dung khớp bộ lọc."}
          </div>
        )}
      </article>
    </section>
  );
}
