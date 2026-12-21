"use client";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec, jsonFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { FacebookPage } from "./types";
import {
  ChevronRightIcon,
  DownloadIcon,
} from "@/app/workspace/components/icons";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { buttonClass } from "@/app/components/ui-primitives";
import { fetchAllFacebookPages } from "./channels-data";
import { fetchPlatformOverview, rangeForDays } from "@/lib/insights-client";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";
import type { CustomDateRange } from "@/app/components/insights-filter-bar";
import type { PlatformOverview } from "@/types/insights";
import {
  ActivityTrendCard,
  CategoryDistributionCard,
  OverviewStats,
  PeriodSelect,
  RecentActivityCard,
  TopPagesCard,
} from "@/app/components/overview-widgets";

const DATE_INPUT =
  "h-9 rounded-xl border border-app-border bg-app-field px-3 text-xs font-medium text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15";

/** "7"/"30"/"90" trailing days, or an explicit custom {from,to}. Falls back to 7 days until both custom dates are picked. */
function resolvePeriodRange(period: string, customRange?: CustomDateRange) {
  if (period === "custom") {
    if (customRange?.from && customRange?.to) {
      return customRange.from <= customRange.to
        ? customRange
        : { from: customRange.to, to: customRange.from };
    }
    return rangeForDays(7);
  }
  return rangeForDays(Number(period));
}

const FACEBOOK_RANGE_CODEC = jsonFilterCodec<CustomDateRange | undefined>();

export function OverviewDashboard() {
  const t = useTranslations("workspaceFacebook.overview");
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useUrlFilterState("period", "7", textFilterCodec);
  const [customRange, setCustomRange] = useUrlFilterState<CustomDateRange | undefined>("range", undefined, FACEBOOK_RANGE_CODEC);
  const [searchValue, setSearchValue] = useUrlFilterState("q", "", textFilterCodec);
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const loadPages = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);

    try {
      const loadedPages = await fetchAllFacebookPages(signal);
      setPages(loadedPages);
    } catch (caughtError) {
      if (caughtError instanceof DOMException && caughtError.name === "AbortError") return;
      setPages([]);
      setError(caughtError instanceof Error ? caughtError.message : t("loadPagesError"));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load dashboard data from the internal API after mount
    loadPages(controller.signal);
    return () => controller.abort();
  }, [loadPages]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function loadOverview() {
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const range = resolvePeriodRange(period, customRange);
        const data = await fetchPlatformOverview(range, controller.signal);
        if (!cancelled) setOverview(data);
      } catch (caughtError) {
        if (caughtError instanceof DOMException && caughtError.name === "AbortError") return;
        if (!cancelled) {
          setOverview(null);
          setOverviewError(
            caughtError instanceof Error ? caughtError.message : t("loadOverviewError"),
          );
        }
      } finally {
        if (!cancelled) setOverviewLoading(false);
      }
    }

    // A "custom" period with only one end picked so far isn't a range yet —
    // wait for the second date instead of firing off a request for it.
    if (period === "custom" && (!customRange?.from || !customRange?.to)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- bails out of the pending fetch while the user is still picking the custom range
      setOverviewLoading(false);
      return () => controller.abort();
    }

    loadOverview();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the two date strings should retrigger the fetch, not a new customRange object identity
  }, [period, customRange?.from, customRange?.to]);

  function handleExportExcel() {
    if (!overview) return;

    const metricLabel = t("export.metricLabel");
    const valueLabel = t("export.valueLabel");

    downloadWorkbook(`${t("export.fileNamePrefix")}-${timestampForFilename()}`, [
      {
        name: t("export.sheetOverviewName"),
        rows: [
          { [metricLabel]: t("export.dateRange"), [valueLabel]: `${overview.range.from} → ${overview.range.to}` },
          { [metricLabel]: t("export.totalPages"), [valueLabel]: pages.length },
          { [metricLabel]: t("export.posts"), [valueLabel]: overview.totals.posts },
          { [metricLabel]: t("export.comments"), [valueLabel]: overview.totals.comments },
          { [metricLabel]: t("export.reactions"), [valueLabel]: overview.totals.reactions },
          { [metricLabel]: t("export.shares"), [valueLabel]: overview.totals.shares },
          { [metricLabel]: t("export.messages"), [valueLabel]: overview.totals.newConversations },
          { [metricLabel]: t("export.reach"), [valueLabel]: overview.totals.reach },
          { [metricLabel]: t("export.engagements"), [valueLabel]: overview.totals.engagements },
        ],
      },
      {
        name: t("export.sheetDailyName"),
        rows: overview.daily.map((row) => ({
          [t("export.date")]: row.date,
          [t("export.posts")]: row.posts,
          [t("export.comments")]: row.comments,
          [t("export.shares")]: row.shares,
          [t("export.newMessages")]: row.newConversations,
        })),
      },
      {
        name: t("export.sheetTopPagesName"),
        rows: overview.topPages.map((page, index) => ({
          [t("export.rank")]: index + 1,
          [t("export.fanpage")]: page.pageName,
          [t("export.pageId")]: page.pageId,
          [t("export.posts")]: page.posts,
          [t("export.comments")]: page.comments,
          [t("export.shares")]: page.shares,
          [t("export.newMessages")]: page.newConversations,
        })),
      },
      {
        name: t("export.sheetRecentActivityName"),
        rows: overview.recentPosts.map((post) => ({
          [t("export.fanpage")]: post.pageName,
          [t("export.publishedAt")]: post.publishedAt.slice(0, 10),
          [t("export.content")]: post.message ?? "",
          [t("export.reach")]: post.reach,
          [t("export.engagements")]: post.engagements,
          [t("export.comments")]: post.comments,
          [t("export.reactions")]: post.reactions,
          [t("export.shares")]: post.shares,
          [t("export.link")]: post.permalink ?? "",
        })),
      },
    ]);
  }

  return (
    <DashboardShell
      platform="facebook"
      activeItem="overview"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
      showUpgradeCard
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="dashboard-reveal mb-4 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/platforms" className="transition hover:text-[#2563EB]">{t("breadcrumbHome")}</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <Link href="/workspace/facebook" className="transition hover:text-[#2563EB]">Facebook</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span aria-current="page" className="text-[#465A78] dark:text-slate-300">{t("breadcrumbCurrent")}</span>
            </nav>
            <h1 className="text-[24px] font-bold leading-tight tracking-[-0.03em] text-app-ink sm:text-[28px]">
              {t("heading")}
            </h1>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              {t("description")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:shrink-0 xl:flex-nowrap">
            <PeriodSelect value={period} onChange={setPeriod} showCalendar />
            {period === "custom" && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label={t("fromDate")}
                  value={customRange?.from ?? ""}
                  max={customRange?.to || undefined}
                  onChange={(event) =>
                    setCustomRange({
                      from: event.target.value,
                      to: customRange?.to ?? event.target.value,
                    })
                  }
                  className={DATE_INPUT}
                />
                <span className="text-[13px] text-[#8290A8] dark:text-[#B8C7DC]">–</span>
                <input
                  type="date"
                  aria-label={t("toDate")}
                  value={customRange?.to ?? ""}
                  min={customRange?.from || undefined}
                  onChange={(event) =>
                    setCustomRange({
                      from: customRange?.from ?? event.target.value,
                      to: event.target.value,
                    })
                  }
                  className={DATE_INPUT}
                />
              </div>
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!overview}
              title={overview ? undefined : t("exportDisabledTitle")}
              className={buttonClass("primary", "sm")}
            >
              <DownloadIcon className="h-4 w-4" />
              {t("exportReport")}
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="mb-4 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => loadPages()} className="shrink-0 rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-semibold transition hover:bg-rose-200 dark:bg-rose-900/40 dark:hover:bg-rose-900/60">{t("retry")}</button>
          </div>
        )}

        <OverviewStats
          totalPages={pages.length}
          totalPosts={overview?.totals.posts ?? 0}
          totalComments={overview?.totals.comments ?? 0}
          totalShares={overview?.totals.shares ?? 0}
          totalConversations={overview?.totals.newConversations ?? 0}
          period={period}
          loading={loading || overviewLoading}
          hasError={Boolean(error) || Boolean(overviewError)}
        />

        <section className="mt-3.5 grid min-w-0 grid-cols-1 gap-3.5 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.9fr)]">
          <ActivityTrendCard
            period={period}
            onPeriodChange={setPeriod}
            data={overview?.daily ?? []}
            loading={overviewLoading}
            hasError={Boolean(overviewError)}
          />
          <CategoryDistributionCard pages={pages} loading={loading} hasError={Boolean(error)} />
        </section>

        <section className="mt-3.5 grid min-w-0 grid-cols-1 gap-3.5 xl:grid-cols-2">
          <RecentActivityCard
            posts={overview?.recentPosts ?? []}
            loading={overviewLoading}
            hasError={Boolean(overviewError)}
          />
          <TopPagesCard
            topPages={overview?.topPages ?? []}
            loading={overviewLoading}
            hasError={Boolean(overviewError)}
          />
        </section>
      </main>
    </DashboardShell>
  );
}
