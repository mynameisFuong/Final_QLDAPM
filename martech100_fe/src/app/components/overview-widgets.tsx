"use client";

import type { CSSProperties, ReactNode } from "react";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipContentProps } from "recharts";
import type { FacebookPage } from "@/app/workspace/facebook/types";
import type { PlatformDailyPoint, PlatformRecentPost, PlatformTopPage } from "@/types/insights";
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CommentIcon,
  DocumentIcon,
  LayersIcon,
  MessageIcon,
  PagesIcon,
  PostIcon,
  ReportIcon,
  ShareIcon,
} from "@/app/workspace/components/icons";
import {
  AXIS_PROPS,
  GRID_PROPS,
  ScrollableChart,
  TooltipCard,
  formatCompact,
  formatDayLabel,
  formatNumber,
} from "./charts/chart-kit";

type OverviewStatsProps = {
  totalPages: number;
  totalPosts: number;
  totalComments: number;
  totalShares: number;
  totalConversations: number;
  period?: string;
  loading: boolean;
  hasError: boolean;
};

type StatTone = "blue" | "purple" | "orange" | "teal" | "pink";

const statTones: Record<StatTone, { icon: string; bar: string; glow: string }> = {
  blue: {
    icon: "bg-[#E8F1FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300",
    bar: "bg-[#4B8AF7]",
    glow: "bg-blue-400/10",
  },
  purple: {
    icon: "bg-[#F0E7FF] text-[#8B5CF6] dark:bg-violet-500/15 dark:text-violet-300",
    bar: "bg-[#A56BF2]",
    glow: "bg-violet-400/10",
  },
  orange: {
    icon: "bg-[#FFF0DF] text-[#F59E0B] dark:bg-amber-500/15 dark:text-amber-300",
    bar: "bg-[#FDB04B]",
    glow: "bg-amber-400/10",
  },
  teal: {
    icon: "bg-[#DFF8F1] text-[#10B981] dark:bg-emerald-500/15 dark:text-emerald-300",
    bar: "bg-[#48D3BC]",
    glow: "bg-emerald-400/10",
  },
  pink: {
    icon: "bg-[#FDE7F3] text-[#EC4899] dark:bg-pink-500/15 dark:text-pink-300",
    bar: "bg-[#F472B6]",
    glow: "bg-pink-400/10",
  },
};

function DecorativeBars({ color }: { color: string }) {
  return (
    <div aria-hidden="true" className="flex h-5 shrink-0 items-end gap-[3px] opacity-75">
      {[6, 11, 8, 15, 20].map((height, index) => (
        <span key={index} className={`w-1 rounded-t-full ${color}`} style={{ height }} />
      ))}
    </div>
  );
}

function StatCard({
  title,
  value,
  description,
  icon,
  tone,
  loading,
}: {
  title: string;
  value: string;
  description: string;
  icon: ReactNode;
  tone: StatTone;
  loading?: boolean;
}) {
  const palette = statTones[tone];
  return (
    <article className="dashboard-reveal dashboard-hover-lift relative flex min-h-[112px] min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white p-3.5 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] 2xl:p-4">
      <span className={`absolute -bottom-10 -right-8 h-24 w-32 rounded-full blur-2xl ${palette.glow}`} />
      <div className="relative flex items-center gap-2.5">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${palette.icon}`}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium text-[#536784] dark:text-slate-400 2xl:text-[13px]" title={title}>{title}</p>
          {loading ? (
            <div className="mt-1.5 h-7 w-16 animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
          ) : (
            <p className="mt-0.5 text-[25px] font-bold leading-7 tracking-[-0.04em] tabular-nums text-[#13213A] dark:text-white 2xl:text-[26px]">{value}</p>
          )}
        </div>
      </div>
      <div className="relative mt-2.5 flex items-end justify-between gap-2">
        <p className="min-w-0 flex-1 truncate text-[11px] text-[#71819A] dark:text-slate-400 2xl:text-xs" title={description}>{description}</p>
        <DecorativeBars color={palette.bar} />
      </div>
    </article>
  );
}

export function OverviewStats({
  totalPages,
  totalPosts,
  totalComments,
  totalShares,
  totalConversations,
  period,
  loading,
  hasError,
}: OverviewStatsProps) {
  const t = useTranslations("workspaceFacebook.stats");
  const tPeriod = useTranslations("workspaceFacebook.periodSelect");
  const errorValue = t("errorValue");
  const errorDescription = t("errorDescription");
  const periodDescription =
    period === "7"
      ? tPeriod("last7Days")
      : period === "30"
        ? tPeriod("last30Days")
        : period === "90"
          ? tPeriod("last90Days")
          : period === "custom"
            ? t("periodCustomShort")
            : t("periodDescription");

  return (
    <section aria-label={t("ariaLabel")} className="dashboard-stagger grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <StatCard
        title={t("totalPagesTitle")}
        value={hasError ? errorValue : String(totalPages)}
        description={hasError ? errorDescription : t("totalPagesDescription")}
        icon={<LayersIcon className="h-6 w-6" />}
        tone="blue"
        loading={loading}
      />
      <StatCard
        title={t("postsTitle")}
        value={hasError ? errorValue : formatNumber(totalPosts)}
        description={hasError ? errorDescription : periodDescription}
        icon={<DocumentIcon className="h-6 w-6" />}
        tone="purple"
        loading={loading}
      />
      <StatCard
        title={t("commentsTitle")}
        value={hasError ? errorValue : formatNumber(totalComments)}
        description={hasError ? errorDescription : periodDescription}
        icon={<CommentIcon className="h-6 w-6" />}
        tone="orange"
        loading={loading}
      />
      <StatCard
        title={t("sharesTitle")}
        value={hasError ? errorValue : formatNumber(totalShares)}
        description={hasError ? errorDescription : periodDescription}
        icon={<ShareIcon className="h-6 w-6" />}
        tone="pink"
        loading={loading}
      />
      <StatCard
        title={t("messagesTitle")}
        value={hasError ? errorValue : formatNumber(totalConversations)}
        description={hasError ? errorDescription : t("messagesDescription")}
        icon={<MessageIcon className="h-6 w-6" />}
        tone="teal"
        loading={loading}
      />
    </section>
  );
}

function PeriodSelect({
  value,
  onChange,
  compact = false,
  showCalendar = false,
}: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
  showCalendar?: boolean;
}) {
  const t = useTranslations("workspaceFacebook.periodSelect");

  return (
    <label className={`relative block w-auto shrink-0 ${compact ? "min-w-[144px]" : "min-w-[156px]"}`}>
      <span className="sr-only">{t("srLabel")}</span>
      {showCalendar && (
        <CalendarIcon className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#52627A] dark:text-slate-400" />
      )}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`h-9 w-full appearance-none whitespace-nowrap rounded-xl border border-app-border bg-app-field pr-8 text-[13px] font-medium text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15 ${showCalendar ? "pl-9" : "pl-3"}`}
      >
        <option value="7">{t("last7Days")}</option>
        <option value="30">{t("last30Days")}</option>
        <option value="90">{t("last90Days")}</option>
        <option value="custom">{t("custom")}</option>
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
    </label>
  );
}

const TREND_SERIES = {
  posts: "#2563EB",
  comments: "#8B5CF6",
  shares: "#EC4899",
  newConversations: "#14B8A6",
} as const;

function makeActivityTrendTooltip(labels: Record<keyof typeof TREND_SERIES, string>) {
  return function ActivityTrendTooltip({ active, payload, label }: TooltipContentProps) {
    if (!active || !payload?.length) return null;
    return (
      <TooltipCard
        title={formatDayLabel(String(label))}
        rows={payload.map((entry) => ({
          name: labels[entry.dataKey as keyof typeof TREND_SERIES] ?? String(entry.name ?? ""),
          value: formatNumber(Number(entry.value ?? 0)),
          color: entry.color ?? TREND_SERIES.posts,
        }))}
      />
    );
  };
}

export function ActivityTrendCard({
  period,
  onPeriodChange,
  data,
  loading,
  hasError,
}: {
  period: string;
  onPeriodChange: (value: string) => void;
  data: PlatformDailyPoint[];
  loading: boolean;
  hasError: boolean;
}) {
  const t = useTranslations("workspaceFacebook.activityTrend");
  const hasActivity = data.some(
    (point) => point.posts || point.comments || point.shares || point.newConversations,
  );
  const trendLabels = useMemo<Record<keyof typeof TREND_SERIES, string>>(
    () => ({
      posts: t("legendPosts"),
      comments: t("legendComments"),
      shares: t("legendShares"),
      newConversations: t("legendMessages"),
    }),
    [t],
  );
  const ActivityTrendTooltip = useMemo(() => makeActivityTrendTooltip(trendLabels), [trendLabels]);

  return (
    <article className="dashboard-reveal min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">{t("title")}</h2>
          <p className="mt-1 text-xs text-[#71819A] dark:text-slate-400">{t("description")}</p>
        </div>
        <PeriodSelect value={period} onChange={onPeriodChange} compact />
      </div>

      <div className="mt-4 flex flex-wrap gap-4 text-[11px] font-medium text-[#52627A] dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5"><i suppressHydrationWarning className="h-2 w-2 rounded-full" style={{ backgroundColor: TREND_SERIES.posts }} />{trendLabels.posts}</span>
        <span className="inline-flex items-center gap-1.5"><i suppressHydrationWarning className="h-2 w-2 rounded-full" style={{ backgroundColor: TREND_SERIES.comments }} />{trendLabels.comments}</span>
        <span className="inline-flex items-center gap-1.5"><i suppressHydrationWarning className="h-2 w-2 rounded-full" style={{ backgroundColor: TREND_SERIES.shares }} />{trendLabels.shares}</span>
        <span className="inline-flex items-center gap-1.5"><i suppressHydrationWarning className="h-2 w-2 rounded-full" style={{ backgroundColor: TREND_SERIES.newConversations }} />{trendLabels.newConversations}</span>
      </div>

      {loading ? (
        <div className="mt-3 h-[190px] animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      ) : hasError || !hasActivity ? (
        <div className="relative mt-3 h-[190px] overflow-hidden rounded-xl" role="img" aria-label={t("emptyAriaLabel")}>
          <div aria-hidden="true" className="absolute inset-0 flex flex-col justify-between py-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <span key={index} className="block border-t border-dashed border-[#E7ECF4] dark:border-slate-800" />
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="rounded-xl border border-[#E5EBF5] bg-white/95 px-5 py-4 text-center shadow-sm backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/95">
              <ReportIcon className="mx-auto h-6 w-6 text-[#94A3B8]" />
              <p className="mt-2 text-sm font-semibold text-[#354B6B] dark:text-slate-200">
                {hasError ? t("errorTitle") : t("emptyTitle")}
              </p>
              <p className="mt-1 text-[11px] text-[#8290A8]">
                {hasError ? t("errorDescription") : t("emptyDescription")}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <ScrollableChart pointCount={data.length} minPointWidth={28}>
            <ResponsiveContainer width="100%" height={190}>
              <LineChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid {...GRID_PROPS} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDayLabel}
                  interval="preserveStartEnd"
                  minTickGap={24}
                  {...AXIS_PROPS}
                />
                <YAxis tickFormatter={formatCompact} width={40} {...AXIS_PROPS} />
                <Tooltip cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }} content={ActivityTrendTooltip} />
                <Line type="monotone" dataKey="posts" stroke={TREND_SERIES.posts} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
                <Line type="monotone" dataKey="comments" stroke={TREND_SERIES.comments} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
                <Line type="monotone" dataKey="shares" stroke={TREND_SERIES.shares} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
                <Line type="monotone" dataKey="newConversations" stroke={TREND_SERIES.newConversations} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
              </LineChart>
            </ResponsiveContainer>
          </ScrollableChart>
        </div>
      )}
    </article>
  );
}

type CategorySlice = {
  name: string;
  count: number;
  color: string;
  percent: number;
};

const categoryColors = ["#2563EB", "#7C3AED", "#F59E0B", "#14B8A6", "#EC4899", "#A855F7"];

function buildCategorySlices(
  pages: FacebookPage[],
  labels: { uncategorized: string; other: string },
): CategorySlice[] {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const name = page.category?.trim() || labels.uncategorized;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  const sorted = Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi"));
  const leading = sorted.slice(0, 5);
  const otherCount = sorted.slice(5).reduce((sum, item) => sum + item.count, 0);
  const grouped = otherCount > 0 ? [...leading, { name: labels.other, count: otherCount }] : leading;

  return grouped.map((item, index) => ({
    ...item,
    color: categoryColors[index],
    percent: pages.length === 0 ? 0 : Math.round((item.count / pages.length) * 100),
  }));
}

function buildDonutGradient(slices: CategorySlice[]) {
  let cursor = 0;
  const stops = slices.map((slice) => {
    const start = cursor;
    cursor += slice.percent;
    return `${slice.color} ${start}% ${cursor}%`;
  });
  return `conic-gradient(${stops.join(", ")})`;
}

export function CategoryDistributionCard({
  pages,
  loading,
  hasError,
}: {
  pages: FacebookPage[];
  loading: boolean;
  hasError: boolean;
}) {
  const t = useTranslations("workspaceFacebook.categoryDistribution");
  const categoryLabels = useMemo(
    () => ({ uncategorized: t("uncategorized"), other: t("other") }),
    [t],
  );
  const slices = useMemo(() => buildCategorySlices(pages, categoryLabels), [pages, categoryLabels]);
  const donutStyle: CSSProperties = { background: buildDonutGradient(slices) };

  return (
    <article className="dashboard-reveal min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] sm:p-5">
      <h2 className="text-base font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">{t("title")}</h2>
      <p className="mt-1 text-xs text-[#71819A] dark:text-slate-400">{t("description")}</p>

      {loading ? (
        <div className="mt-6 flex items-center justify-center gap-7">
          <div className="h-36 w-36 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
          <div className="w-40 space-y-3">{Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />)}</div>
        </div>
      ) : hasError || slices.length === 0 ? (
        <div className="flex h-[224px] items-center justify-center text-center">
          <div>
            <LayersIcon className="mx-auto h-7 w-7 text-[#94A3B8]" />
            <p className="mt-2 text-sm font-semibold text-[#354B6B] dark:text-slate-200">{t("emptyTitle")}</p>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid items-center gap-5 sm:grid-cols-[150px_1fr] xl:grid-cols-1 2xl:grid-cols-[150px_1fr]">
          <div className="dashboard-chart-in mx-auto flex h-[150px] w-[150px] items-center justify-center rounded-full" style={donutStyle}>
            <div className="flex h-[86px] w-[86px] flex-col items-center justify-center rounded-full bg-white shadow-inner dark:bg-[#111827]">
              <strong className="text-xl font-bold text-[#17243D] dark:text-white">{pages.length}</strong>
              <span className="text-[10px] text-[#71819A] dark:text-slate-400">{t("fanpageLabel")}</span>
            </div>
          </div>
          <ul className="min-w-0 space-y-2.5">
            {slices.map((slice) => (
              <li key={slice.name} className="grid grid-cols-[10px_minmax(0,1fr)_24px_34px] items-center gap-2 text-[11px]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: slice.color }} />
                <span className="truncate font-medium text-[#354B6B] dark:text-slate-300" title={slice.name}>{slice.name}</span>
                <strong className="text-right text-[#17243D] dark:text-slate-100">{slice.count}</strong>
                <span className="text-right text-[#71819A] dark:text-slate-400">{slice.percent}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function EmptyWidget({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="flex min-h-[180px] items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] bg-[#FAFCFF] px-5 text-center dark:border-slate-700 dark:bg-slate-900/50">
      <div>
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#94A3B8] shadow-sm dark:bg-slate-800">{icon}</span>
        <p className="mt-3 text-sm font-semibold text-[#354B6B] dark:text-slate-200">{title}</p>
        <p className="mt-1 max-w-xs text-[11px] leading-4 text-[#8290A8] dark:text-slate-400">{description}</p>
      </div>
    </div>
  );
}

function WidgetHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-[15px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">{title}</h2>
      {description && <p className="mt-0.5 text-[11px] text-[#71819A] dark:text-slate-400">{description}</p>}
    </div>
  );
}

/** Caps preview text to a character count, not just a CSS line-clamp — a run of short words can fill several lines before `line-clamp` ever kicks in. */
function truncateText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength).trimEnd()}…` : trimmed;
}

function formatPostTime(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** The post's own photo when it has one; otherwise the generic document icon it always had. */
function RecentPostThumbnail({ post }: { post: PlatformRecentPost }) {
  const [failed, setFailed] = useState(false);

  if (post.thumbnailUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- URL is returned dynamically by Facebook Graph API
      <img
        src={post.thumbnailUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-9 w-9 shrink-0 rounded-xl object-cover"
      />
    );
  }

  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E8F1FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
      <DocumentIcon className="h-4 w-4" />
    </span>
  );
}

export function RecentActivityCard({
  posts,
  loading,
  hasError,
}: {
  posts: PlatformRecentPost[];
  loading: boolean;
  hasError: boolean;
}) {
  const t = useTranslations("workspaceFacebook.recentActivity");

  return (
    <article className="dashboard-reveal min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <WidgetHeader title={t("title")} description={t("description")} />
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : hasError || posts.length === 0 ? (
        <EmptyWidget
          icon={<ReportIcon className="h-5 w-5" />}
          title={hasError ? t("errorTitle") : t("emptyTitle")}
          description={hasError ? t("errorDescription") : t("emptyDescription")}
        />
      ) : (
        <ul className="space-y-2">
          {posts.map((post) => (
            <li key={post.postId}>
              <Link
                href={`/workspace/facebook/pages/performance/${post.pageId}`}
                className="flex items-start gap-3 rounded-xl border border-transparent p-2.5 transition hover:border-[#E5EBF5] hover:bg-[#FAFCFF] dark:hover:border-slate-700 dark:hover:bg-white/5"
              >
                <RecentPostThumbnail post={post} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-semibold text-[#263956] dark:text-slate-200">{post.pageName}</span>
                    <span className="shrink-0 text-[10px] text-[#8290A8] dark:text-[#B8C7DC]">{formatPostTime(post.publishedAt)}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-1 block text-[11px] text-[#64748B] dark:text-slate-400">
                    {post.message?.trim()
                      ? truncateText(post.message, 60)
                      : t("noTextContent")}
                  </span>
                  <span className="mt-1 block text-[10px] text-[#8290A8] dark:text-[#B8C7DC]">
                    {t("engagementsAndComments", {
                      engagements: formatNumber(post.engagements),
                      comments: formatNumber(post.comments),
                    })}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

type RankingTabId = "posts" | "comments" | "shares" | "newConversations";

export function TopPagesCard({
  topPages,
  loading,
  hasError,
}: {
  topPages: PlatformTopPage[];
  loading: boolean;
  hasError: boolean;
}) {
  const t = useTranslations("workspaceFacebook.topPages");
  const [activeTab, setActiveTab] = useState<RankingTabId>("posts");
  const rankingTabs = useMemo(
    () => [
      { id: "posts" as const, label: t("tabPosts") },
      { id: "comments" as const, label: t("tabComments") },
      { id: "shares" as const, label: t("tabShares") },
      { id: "newConversations" as const, label: t("tabMessages") },
    ],
    [t],
  );
  const ranked = useMemo(
    () =>
      [...topPages]
        .sort((a, b) => b[activeTab] - a[activeTab])
        .filter((page) => page[activeTab] > 0)
        .slice(0, 5),
    [topPages, activeTab],
  );
  const activeLabel = rankingTabs.find((tab) => tab.id === activeTab)?.label ?? "";

  return (
    <article className="dashboard-reveal min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <WidgetHeader title={t("title")} />
      <div className="mb-3 flex items-center gap-0.5 overflow-x-auto rounded-xl bg-[#F1F5FB] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:bg-slate-800" role="tablist" aria-label={t("tabsAriaLabel")}>
        {rankingTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-auto shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-all duration-200 ${activeTab === tab.id ? "bg-white text-[#2563EB] shadow-sm dark:bg-slate-700 dark:text-blue-300" : "text-[#64748B] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-200"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      ) : hasError || ranked.length === 0 ? (
        <EmptyWidget
          icon={<LayersIcon className="h-5 w-5" />}
          title={hasError ? t("errorTitle") : t("emptyTitle", { label: activeLabel.toLocaleLowerCase() })}
          description={hasError ? t("errorDescription") : t("emptyDescription")}
        />
      ) : (
        <ol className="space-y-1.5">
          {ranked.map((page, index) => (
            <li key={page.pageId}>
              <Link
                href={`/workspace/facebook/pages/performance/${page.pageId}`}
                className="flex items-center gap-2.5 rounded-xl p-2 transition hover:bg-[#FAFCFF] dark:hover:bg-white/5"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F1F5FB] text-[11px] font-bold text-[#52627A] dark:bg-slate-800 dark:text-slate-300">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#263956] dark:text-slate-200">{page.pageName}</span>
                <span className="shrink-0 text-[12px] font-bold tabular-nums text-[#17243D] dark:text-slate-100">{formatNumber(page[activeTab])}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

export function QuickManagementCard() {
  const t = useTranslations("workspaceFacebook.quickManagement");
  const quickActions = useMemo(
    () => [
      { title: t("managePagesTitle"), description: t("managePagesDescription"), href: "/workspace/facebook/pages", icon: PagesIcon, tone: "bg-[#E8F1FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300" },
      { title: t("viewPostsTitle"), description: t("viewPostsDescription"), href: "/workspace/facebook/posts", icon: PostIcon, tone: "bg-[#F0E7FF] text-[#8B5CF6] dark:bg-violet-500/15 dark:text-violet-300" },
      { title: t("viewCommentsTitle"), description: t("comingSoon"), icon: CommentIcon, tone: "bg-[#FFF0DF] text-[#F59E0B] dark:bg-amber-500/15 dark:text-amber-300" },
      { title: t("viewMessagesTitle"), description: t("viewMessagesDescription"), href: "/workspace/facebook/messages", icon: MessageIcon, tone: "bg-[#DFF8F1] text-[#10B981] dark:bg-emerald-500/15 dark:text-emerald-300" },
    ],
    [t],
  );

  return (
    <article className="dashboard-reveal min-w-0 rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <WidgetHeader title={t("title")} />
      <ul className="space-y-2">
        {quickActions.map((action) => {
          const Icon = action.icon;
          const content = (
            <>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${action.tone}`}><Icon className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] font-semibold text-[#263956] dark:text-slate-200">{action.title}</span>
                <span className="mt-0.5 block truncate text-[10px] text-[#8290A8] dark:text-slate-400">{action.description}</span>
              </span>
              {action.href ? <ChevronRightIcon className="h-4 w-4 text-[#52627A]" /> : <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-[#71819A] dark:bg-slate-800 dark:text-slate-400">{t("comingSoon")}</span>}
            </>
          );

          return (
            <li key={action.title}>
              {action.href ? (
                <Link href={action.href} className="flex items-center gap-3 rounded-xl border border-[#E5EBF5] p-2.5 transition duration-200 hover:-translate-y-0.5 hover:border-[#C7D8F2] hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:hover:border-slate-600">
                  {content}
                </Link>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-[#E5EBF5] p-2.5 opacity-75 dark:border-slate-700" aria-disabled="true">
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

export { PeriodSelect };

