"use client";

import { useEffect, useMemo, useState } from "react";
import { useUrlFilterState, textFilterCodec, choiceFilterCodec, jsonFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Heart,
  MessageSquare,
  MousePointerClick,
  Percent,
  RefreshCw,
  Share2,
  ThumbsDown,
  UserPlus,
  Wallet,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  InsightsFilterBar,
  reachSourceHint,
  reachSourceLabel,
  resolveDateRange,
  type CustomDateRange,
} from "@/app/components/insights-filter-bar";
import { MetricCard } from "@/app/components/metrics/metric-card";
import { NegativeFeedbackWidget } from "@/app/components/metrics/negative-feedback-widget";
import {
  EngagementRateChart,
  EngagementSentimentChart,
  FollowerGrowthChart,
  NegativeFeedbackTrendChart,
  ReachImpressionsChart,
} from "@/app/components/charts/page-charts";
import { TopPostsTable } from "@/app/components/charts/top-posts-table";
import {
  formatCompact,
  formatCurrency,
  formatNumber,
} from "@/app/components/charts/chart-kit";
import {
  aggregatePageMetrics,
  buildDailyRows,
  fetchInsightPages,
  fetchPageMetric,
  fetchPostsForScope,
  syncPageInsights,
} from "@/lib/insights-client";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";
import type { TrendGranularity } from "@/lib/trend-granularity";
import type {
  DateRangePresetId,
  EngagementSentiment,
  PageMetric,
  PageOption,
  PostMetric,
  ReachSource,
} from "@/types/insights";

const PAGE_DATE_CODEC = choiceFilterCodec<DateRangePresetId>(["7d", "28d", "month", "custom"]);
const PAGE_RANGE_CODEC = jsonFilterCodec<CustomDateRange | undefined>();
const REACH_CODEC = choiceFilterCodec<ReachSource>(["all", "organic", "paid", "viral"]);
const SENTIMENT_CODEC = choiceFilterCodec<EngagementSentiment>(["both", "positive", "negative"]);

export function PagesInsightsDashboard({
  initialPageId = "all",
}: {
  initialPageId?: string;
}) {
  const t = useTranslations("miscPages");
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  // Pinned by the /pages/[pageId] route: that Page only, filter hidden.
  const isPinnedToRoute = initialPageId !== "all";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Dynamic scope on the plain /pages route: empty = every Page. Seeded from
  // ?pageIds=... so a selection survives a reload or gets shared via the URL.
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() => {
    if (isPinnedToRoute) return [];
    const raw = searchParams.get("pageIds");
    return raw ? raw.split(",").filter(Boolean) : [];
  });

  // Keeps selectedPageIds as the single source of truth: this only writes
  // the URL after a selection changes, it never reads it back afterwards.
  useEffect(() => {
    if (isPinnedToRoute) return;
    const params = new URLSearchParams(searchParams.toString());
    if (selectedPageIds.length > 0) {
      params.set("pageIds", selectedPageIds.join(","));
    } else {
      params.delete("pageIds");
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPageIds]);

  const [preset, setPreset] = useUrlFilterState<DateRangePresetId>("date", "28d", PAGE_DATE_CODEC);
  const [customRange, setCustomRange] = useUrlFilterState<CustomDateRange | undefined>("range", undefined, PAGE_RANGE_CODEC);
  const [granularity, setGranularity] = useState<TrendGranularity>("day");
  const [reachSource, setReachSource] = useUrlFilterState<ReachSource>("reach", "all", REACH_CODEC);
  const [sentiment, setSentiment] = useUrlFilterState<EngagementSentiment>("sentiment", "both", SENTIMENT_CODEC);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  // Bumped after a sync so the loader below re-runs against fresh rows.
  const [reloadKey, setReloadKey] = useState(0);

  // The Page is already pinned by the route (/pages/[pageId]); showing the
  // scope dropdown again there would just duplicate it.
  const showPageFilter = !isPinnedToRoute;

  const [pages, setPages] = useState<PageOption[]>([]);
  const [metric, setMetric] = useState<PageMetric | null>(null);
  const [allPosts, setAllPosts] = useState<PostMetric[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const range = resolveDateRange(preset, customRange);
  const days =
    (new Date(range.to).getTime() - new Date(range.from).getTime()) / 86_400_000 + 1;
  const rangeLabel =
    preset === "month"
      ? t("rangeThisMonth")
      : preset === "custom"
        ? `${range.from} → ${range.to}`
        : t("rangeLastNDays", { days });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const pageOptions = pages.length ? pages : await fetchInsightPages();
        if (cancelled) return;
        if (!pages.length) setPages(pageOptions);

        if (pageOptions.length === 0) {
          if (!cancelled) {
            setMetric(null);
            setAllPosts([]);
            setLoading(false);
          }
          return;
        }

        // The Fanpage directory lists every Page from the Graph API, but only
        // Pages stored and active in our own backend have insights. Showing
        // some other Page's numbers under this URL would be worse than
        // showing nothing, so a Page we don't have is an error, not a
        // fallback.
        let targets: PageOption[];
        if (isPinnedToRoute) {
          const target = pageOptions.find((p) => p.pageId === initialPageId);
          if (!target) {
            if (!cancelled) {
              setMetric(null);
              setAllPosts([]);
              setError(t("noPageData"));
              setLoading(false);
            }
            return;
          }
          targets = [target];
        } else {
          targets =
            selectedPageIds.length === 0
              ? pageOptions
              : pageOptions.filter((page) => selectedPageIds.includes(page.pageId));
          if (targets.length === 0) {
            if (!cancelled) {
              setMetric(null);
              setAllPosts([]);
              setError(t("noPageSelected"));
              setLoading(false);
            }
            return;
          }
        }

        const targetPageIds = targets.map((t) => t.pageId);
        const [pageMetric, posts] = await Promise.all([
          targets.length === 1
            ? fetchPageMetric(targets[0].pageId, targets[0].pageName, range)
            : Promise.all(
                targets.map((page) => fetchPageMetric(page.pageId, page.pageName, range)),
              ).then(aggregatePageMetrics),
          fetchPostsForScope(targetPageIds, pageOptions, range),
        ]);

        if (!cancelled) {
          setMetric(pageMetric);
          setAllPosts(posts);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : t("loadMetricsFailed"),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPinnedToRoute, initialPageId, selectedPageIds, range.from, range.to, reloadKey]);

  // Re-syncing a token only makes sense for exactly one Page at a time.
  const singleTargetPageId = isPinnedToRoute
    ? initialPageId
    : selectedPageIds.length === 1
      ? selectedPageIds[0]
      : null;

  /**
   * Replaces this Page's stored token with a fresh one from Facebook, then
   * re-pulls its metrics for the selected range. Both halves matter: a stale
   * Page token makes every metric read fail, and refreshing the token alone
   * would leave the old (empty) rows on screen.
   */
  async function handleResync() {
    if (!singleTargetPageId || syncing) return;
    setSyncing(true);
    setSyncNote(null);
    try {
      const result = await syncPageInsights(singleTargetPageId, {
        from: range.from,
        to: range.to,
        refreshToken: true,
      });
      setSyncNote(
        t("syncSuccess", { count: result.recordsWritten ?? 0 }),
      );
      setReloadKey((value) => value + 1);
    } catch (err) {
      setSyncNote(
        err instanceof Error ? err.message : t("syncFailed"),
      );
    } finally {
      setSyncing(false);
    }
  }

  const posts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term
      ? allPosts.filter((post) => post.message.toLowerCase().includes(term))
      : allPosts;
  }, [allPosts, search]);

  /** One workbook — overview, day-by-day series, and posts — for whatever scope and range is on screen right now. */
  function handleExportExcel() {
    if (!metric) return;

    downloadWorkbook(`hieu-suat-fanpage-${timestampForFilename()}`, [
      {
        name: t("excel.sheetOverview"),
        rows: [
          { [t("excel.colMetric")]: t("excel.metricFanpage"), [t("excel.colValue")]: metric.pageName },
          { [t("excel.colMetric")]: t("excel.metricDateRange"), [t("excel.colValue")]: rangeLabel },
          { [t("excel.colMetric")]: t("excel.metricReach"), [t("excel.colValue")]: metric.reach.current },
          { [t("excel.colMetric")]: t("excel.metricImpressions"), [t("excel.colValue")]: metric.impressions.current },
          { [t("excel.colMetric")]: t("excel.metricNetFollowerGrowth"), [t("excel.colValue")]: metric.netFollowerGrowth.current },
          { [t("excel.colMetric")]: t("excel.metricTotalFollowers"), [t("excel.colValue")]: metric.followersTotal },
          { [t("excel.colMetric")]: t("excel.metricEngagement"), [t("excel.colValue")]: metric.engagement.current },
          { [t("excel.colMetric")]: t("excel.metricEngagementRate"), [t("excel.colValue")]: metric.engagementRate.current },
          { [t("excel.colMetric")]: t("excel.metricShares"), [t("excel.colValue")]: metric.shares.current },
          { [t("excel.colMetric")]: t("excel.metricNegativeEngagement"), [t("excel.colValue")]: metric.negativeEngagement.current },
          { [t("excel.colMetric")]: t("excel.metricNewConversations"), [t("excel.colValue")]: metric.newConversations.current },
          ...(metric.ads
            ? [
                { [t("excel.colMetric")]: t("excel.metricCpc"), [t("excel.colValue")]: metric.ads.cpc },
                { [t("excel.colMetric")]: t("excel.metricAdSpend"), [t("excel.colValue")]: metric.ads.spend },
              ]
            : []),
        ],
      },
      {
        name: t("excel.sheetDaily"),
        rows: buildDailyRows(metric).map((row) => ({
          [t("excel.colDate")]: row.date,
          [t("excel.colReach")]: row.reach,
          [t("excel.colImpressions")]: row.impressions,
          [t("excel.colNewFollowers")]: row.newFollowers,
          [t("excel.colUnfollows")]: row.unfollows,
          [t("excel.colNetFollowerGrowth")]: row.netFollowerGrowth,
          [t("excel.colEngagementRatePercent")]: row.engagementRatePercent,
          [t("excel.colReactions")]: row.reactions,
          [t("excel.colComments")]: row.comments,
          [t("excel.colShares")]: row.shares,
          [t("excel.colNegativeFeedback")]: row.negativeFeedback,
        })),
      },
      {
        name: t("excel.sheetPosts"),
        rows: posts.map((post) => ({
          [t("excel.colFanpage")]: post.pageName,
          [t("excel.colPostDate")]: post.createdTime.slice(0, 10),
          [t("excel.colContent")]: post.message,
          [t("excel.colType")]: post.mediaType,
          [t("excel.colReach")]: post.reach,
          [t("excel.colImpressions")]: post.impressions,
          [t("excel.colReactions")]: post.reactionsTotal,
          [t("excel.colComments")]: post.comments,
          [t("excel.colShares")]: post.shares,
          [t("excel.colEngagement")]: post.engagement,
          [t("excel.colEngagementRate")]: post.engagementRate,
          [t("excel.colLinkClicks")]: post.linkClicks,
          [t("excel.colCtr")]: post.ctr,
          [t("excel.colLink")]: post.permalink,
        })),
      },
    ]);
  }

  // The reach filter picks one source's slice out of the daily split. Sources
  // overlap (one person can be both organic and boosted reach), so only ever
  // one at a time — see ReachSource.
  const reachSeries = useMemo(
    () =>
      (metric?.reachSourceTrend ?? []).map((point) => ({
        date: point.date,
        value: point[reachSource],
      })),
    [metric, reachSource],
  );
  const impressionsSeries = useMemo(
    () =>
      (metric?.impressionsSourceTrend ?? []).map((point) => ({
        date: point.date,
        value: point[reachSource],
      })),
    [metric, reachSource],
  );

  if (loading && !metric) {
    return (
      <DashboardShell
        platform="facebook"
        activeItem="fanpage"
        mobileTitle={t("mobileTitle")}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("searchPlaceholder")}
      >
        <div className="mx-auto w-full max-w-[1400px] px-4 py-16 text-center sm:px-6">
          <p className="text-[13px] text-[#71819A] dark:text-slate-400">
            {t("loadingMetrics")}
          </p>
        </div>
      </DashboardShell>
    );
  }

  if (error || !metric) {
    return (
      <DashboardShell
        platform="facebook"
        activeItem="fanpage"
        mobileTitle={t("mobileTitle")}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("searchPlaceholder")}
      >
        <div className="mx-auto w-full max-w-[1400px] px-4 py-16 text-center sm:px-6">
          <p className="text-[13px] text-[#71819A] dark:text-slate-400">
            {error ?? t("noPageConnected")}
          </p>
          {syncNote && (
            <p
              role="status"
              className="mt-2 text-[12px] text-[#71819A] dark:text-slate-400"
            >
              {syncNote}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {/* No data is the main reason to land here, so offer the fix. */}
            {singleTargetPageId && (
              <button
                type="button"
                onClick={handleResync}
                disabled={syncing}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-app-primary px-4 text-[13px] font-semibold text-white transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {syncing ? t("syncing") : t("resyncButton")}
              </button>
            )}
            {!showPageFilter && (
              <Link
                href="/workspace/facebook/pages/performance"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#E5EBF5] px-4 text-[13px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t("backToPages")}
              </Link>
            )}
          </div>
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      platform="facebook"
      activeItem="fanpage"
      mobileTitle={t("mobileTitle")}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("searchPlaceholder")}
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
        {!showPageFilter && (
          <Link
            href="/workspace/facebook/pages"
            className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-app-ink-muted transition hover:text-app-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("backToPages")}
          </Link>
        )}

        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/platforms" className="transition hover:text-app-primary">Martech100</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <Link href="/workspace/facebook" className="transition hover:text-app-primary">Facebook</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <Link href="/workspace/facebook/pages" className="transition hover:text-app-primary">Fanpage</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span aria-current="page" className="text-[#465A78] dark:text-slate-300">
                {isPinnedToRoute ? metric.pageName : t("pageTitle")}
              </span>
            </nav>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">
              {t("pageTitle")}
            </h1>
            <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
              {t("pageSubtitle", { pageName: metric.pageName })}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {t("exportExcel")}
            </button>
            {singleTargetPageId && (
              <button
                type="button"
                onClick={handleResync}
                disabled={syncing}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-app-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                {syncing ? t("syncing") : t("resyncButton")}
              </button>
            )}
          </div>
        </header>

        {/* One filter row scoping every number below it. */}
        <div className="mb-5">
          <InsightsFilterBar
            pages={pages}
            selectedPageIds={selectedPageIds}
            onPageIdsChange={setSelectedPageIds}
            preset={preset}
            onPresetChange={setPreset}
            customRange={customRange}
            onCustomRangeChange={setCustomRange}
            showPageFilter={showPageFilter}
            granularity={granularity}
            onGranularityChange={setGranularity}
            reachSource={reachSource}
            onReachSourceChange={setReachSource}
          />
          {syncNote && (
            <p
              role="status"
              className="mt-2 text-[12px] text-[#71819A] dark:text-slate-400"
            >
              {syncNote}
            </p>
          )}
        </div>

        <section
          aria-label={t("overviewSectionAriaLabel")}
          className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label={t("metrics.reach", { source: reachSourceLabel(reachSource) })}
            value={formatCompact(metric.reachBySource[reachSource].current)}
            delta={metric.reachBySource[reachSource]}
            icon={Eye}
            hint={t("metrics.reachHint", { hint: reachSourceHint(reachSource) })}
          />
          <MetricCard
            label={t("metrics.impressions")}
            value={formatCompact(metric.impressions.current)}
            delta={metric.impressions}
            icon={MousePointerClick}
            hint={t("metrics.impressionsHint")}
          />
          <MetricCard
            label={t("metrics.netFollowerGrowth")}
            value={`${metric.netFollowerGrowth.current > 0 ? "+" : ""}${formatNumber(metric.netFollowerGrowth.current)}`}
            delta={metric.netFollowerGrowth}
            icon={UserPlus}
            hint={t("metrics.netFollowerGrowthHint", { total: formatCompact(metric.followersTotal) })}
          />
          <MetricCard
            label={t("metrics.engagement")}
            value={formatCompact(metric.engagement.current)}
            delta={metric.engagement}
            icon={Heart}
            hint={t("metrics.engagementHint")}
          />
          <MetricCard
            label={t("metrics.shares")}
            value={formatCompact(metric.shares.current)}
            delta={metric.shares}
            icon={Share2}
            hint={t("metrics.sharesHint")}
          />
          <MetricCard
            label={t("metrics.negativeEngagement")}
            value={formatNumber(metric.negativeEngagement.current)}
            delta={metric.negativeEngagement}
            polarity="lower-is-better"
            icon={ThumbsDown}
            hint={t("metrics.negativeEngagementHint")}
          />
          <MetricCard
            label={t("metrics.engagementRate")}
            value={`${metric.engagementRate.current.toFixed(2)}%`}
            delta={metric.engagementRate}
            icon={Percent}
            hint={t("metrics.engagementRateHint")}
          />
          <MetricCard
            label={t("metrics.newConversations")}
            value={formatNumber(metric.newConversations.current)}
            delta={metric.newConversations}
            icon={MessageSquare}
            hint={t("metrics.newConversationsHint")}
          />
          {metric.ads ? (
            <>
              <MetricCard
                label={t("metrics.cpc")}
                value={formatCurrency(metric.ads.cpc)}
                polarity="lower-is-better"
                icon={MousePointerClick}
                hint={t("metrics.cpcHint", { count: formatNumber(metric.ads.linkClicks) })}
              />
              <MetricCard
                label={t("metrics.adSpend")}
                value={formatCurrency(metric.ads.spend)}
                icon={Wallet}
                hint={t("metrics.adSpendHint", { cost: formatCurrency(metric.ads.costPerMessage) })}
              />
            </>
          ) : (
            <article className="rounded-2xl border border-dashed border-[#E5EBF5] p-4 dark:border-slate-800 sm:col-span-2">
              <p className="text-[13px] font-semibold text-[#52627A] dark:text-slate-300">
                {t("metrics.noAdsTitle")}
              </p>
              <p className="mt-1 text-[12px] text-[#8290A8] dark:text-[#B8C7DC]">
                {t("metrics.noAdsDescription")}
              </p>
            </article>
          )}
        </section>

        <div className="mb-5">
          <ReachImpressionsChart
            reach={reachSeries}
            impressions={impressionsSeries}
            rangeLabel={rangeLabel}
            granularity={granularity}
            sourceLabel={reachSourceLabel(reachSource)}
          />
        </div>

        <div className="mb-5">
          <EngagementSentimentChart
            data={metric.engagementSentimentTrend}
            rangeLabel={rangeLabel}
            granularity={granularity}
            sentiment={sentiment}
            onSentimentChange={setSentiment}
          />
        </div>

        {/*
          Small multiples, not a dual-axis combo: follower growth (people) and
          ER (percent) share an x-axis but keep separate, honest y-scales.
        */}
        <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <FollowerGrowthChart
            data={metric.followerGrowthTrend}
            rangeLabel={rangeLabel}
            granularity={granularity}
          />
          <EngagementRateChart
            data={metric.engagementRateTrend}
            rangeLabel={rangeLabel}
            granularity={granularity}
          />
        </div>

        <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[1.6fr_1fr]">
          <NegativeFeedbackTrendChart
            data={metric.negativeFeedbackTrend}
            rangeLabel={rangeLabel}
            granularity={granularity}
          />
          <NegativeFeedbackWidget
            metric={metric.negativeFeedback}
            description={t("negativeFeedbackDescription", {
              rangeLabel,
              reach: formatCompact(metric.negativeFeedback.reach),
            })}
          />
        </div>

        <TopPostsTable posts={posts} />
      </div>
    </DashboardShell>
  );
}
