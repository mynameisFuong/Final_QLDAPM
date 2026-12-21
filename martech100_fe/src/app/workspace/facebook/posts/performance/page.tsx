"use client";

import { useEffect, useMemo, useState } from "react";
import { useUrlFilterState, listFilterCodec, textFilterCodec, choiceFilterCodec, jsonFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { ChevronRight, Eye, FileSpreadsheet, Heart, MousePointerClick, Percent } from "lucide-react";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  InsightsFilterBar,
  resolveDateRange,
  type CustomDateRange,
} from "@/app/components/insights-filter-bar";
import { MetricCard } from "@/app/components/metrics/metric-card";
import { TopPostsTable } from "@/app/components/charts/top-posts-table";
import { formatCompact, formatNumber } from "@/app/components/charts/chart-kit";
import { fetchInsightPages, fetchPostsForScope } from "@/lib/insights-client";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";
import type { DateRangePresetId, PageOption, PostMetric } from "@/types/insights";

const POST_DATE_CODEC = choiceFilterCodec<DateRangePresetId>(["7d", "28d", "month", "custom"]);
const POST_RANGE_CODEC = jsonFilterCodec<CustomDateRange | undefined>();

export default function PostsInsightsPage() {
  const t = useTranslations("posts.postsPage");
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [selectedPageIds, setSelectedPageIds] = useUrlFilterState("pageId", [], listFilterCodec);
  const [preset, setPreset] = useUrlFilterState<DateRangePresetId>("date", "28d", POST_DATE_CODEC);
  const [customRange, setCustomRange] = useUrlFilterState<CustomDateRange | undefined>("range", undefined, POST_RANGE_CODEC);

  const [pages, setPages] = useState<PageOption[]>([]);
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
        : t("rangeDays", { days });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const pageOptions = pages.length ? pages : await fetchInsightPages();
        if (cancelled) return;
        if (!pages.length) setPages(pageOptions);

        const posts = await fetchPostsForScope(selectedPageIds, pageOptions, range);
        if (!cancelled) setAllPosts(posts);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("notLoadedError"));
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
  }, [selectedPageIds, range.from, range.to]);

  const posts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term
      ? allPosts.filter((post) => post.message.toLowerCase().includes(term))
      : allPosts;
  }, [allPosts, search]);

  // Roll-ups across the filtered set, so the tiles always match the table.
  const totals = useMemo(() => {
    const reach = posts.reduce((total, post) => total + post.reach, 0);
    const impressions = posts.reduce((total, post) => total + post.impressions, 0);
    const engagement = posts.reduce((total, post) => total + post.engagement, 0);
    const linkClicks = posts.reduce((total, post) => total + post.linkClicks, 0);
    return {
      reach,
      engagement,
      engagementRate: reach > 0 ? (engagement / reach) * 100 : 0,
      linkClicks,
      ctr: impressions > 0 ? (linkClicks / impressions) * 100 : 0,
    };
  }, [posts]);

  return (
    <DashboardShell
      platform="facebook"
      activeItem="posts"
      mobileTitle={t("mobileTitle")}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("searchPlaceholder")}
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/platforms" className="transition hover:text-app-primary">Martech100</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <Link href="/workspace/facebook" className="transition hover:text-app-primary">Facebook</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <Link href="/workspace/facebook/posts" className="transition hover:text-app-primary">Bài viết</Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span aria-current="page" className="text-[#465A78] dark:text-slate-300">{t("title")}</span>
            </nav>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">
              {t("title")}
            </h1>
            <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
              {t("subtitle", { count: formatNumber(posts.length), rangeLabel })}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadWorkbook(`bai-viet-${timestampForFilename()}`, [
                {
                  name: t("exportSheetName"),
                  rows: posts.map((post) => ({
                    [t("exportColumns.pageName")]: post.pageName,
                    [t("exportColumns.createdTime")]: post.createdTime.slice(0, 10),
                    [t("exportColumns.message")]: post.message,
                    [t("exportColumns.mediaType")]: post.mediaType,
                    [t("exportColumns.reach")]: post.reach,
                    [t("exportColumns.impressions")]: post.impressions,
                    [t("exportColumns.reactions")]: post.reactionsTotal,
                    [t("exportColumns.comments")]: post.comments,
                    [t("exportColumns.shares")]: post.shares,
                    [t("exportColumns.engagement")]: post.engagement,
                    [t("exportColumns.engagementRate")]: post.engagementRate,
                    [t("exportColumns.linkClicks")]: post.linkClicks,
                    [t("exportColumns.ctr")]: post.ctr,
                    [t("exportColumns.permalink")]: post.permalink,
                  })),
                },
              ])
            }
            disabled={posts.length === 0}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-app-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-55"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            {t("exportExcel")}
          </button>
        </header>

        <div className="mb-5">
          <InsightsFilterBar
            pages={pages}
            selectedPageIds={selectedPageIds}
            onPageIdsChange={setSelectedPageIds}
            preset={preset}
            onPresetChange={setPreset}
            customRange={customRange}
            onCustomRangeChange={setCustomRange}
          />
        </div>

        <section
          aria-label={t("summaryAriaLabel")}
          className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label={t("totalReach")}
            value={formatCompact(totals.reach)}
            icon={Eye}
            hint={t("totalReachHint", { count: posts.length })}
          />
          <MetricCard
            label={t("totalEngagement")}
            value={formatCompact(totals.engagement)}
            icon={Heart}
            hint={t("totalEngagementHint")}
          />
          <MetricCard
            label={t("avgEngagementRate")}
            value={`${totals.engagementRate.toFixed(2)}%`}
            icon={Percent}
            hint={t("avgEngagementRateHint")}
          />
          <MetricCard
            label={t("linkClicksCtr")}
            value={formatNumber(totals.linkClicks)}
            icon={MousePointerClick}
            hint={t("linkClicksCtrHint", { value: totals.ctr.toFixed(2) })}
          />
        </section>

        {loading ? (
          <p className="rounded-2xl border border-dashed border-[#E5EBF5] p-8 text-center text-[13px] text-[#71819A] dark:border-slate-800 dark:text-slate-400">
            {t("loadingPosts")}
          </p>
        ) : error ? (
          <p className="rounded-2xl border border-dashed border-[#E5EBF5] p-8 text-center text-[13px] text-[#71819A] dark:border-slate-800 dark:text-slate-400">
            {error}
          </p>
        ) : posts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#E5EBF5] p-8 text-center text-[13px] text-[#71819A] dark:border-slate-800 dark:text-slate-400">
            {t("noMatchingPosts", { search })}
          </p>
        ) : (
          <TopPostsTable posts={posts} />
        )}
      </div>
    </DashboardShell>
  );
}
