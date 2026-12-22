"use client";

import { apiFetch } from "@/lib/api-client";
import { useUrlFilterState, textFilterCodec, choiceFilterCodec } from "@/lib/use-url-filter-state";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DocumentIcon,
  DownloadIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";
import type { AggregatedPost } from "../types";
import { PostExplorer } from "./post-explorer";
import { PostStats, type PostStatsSummary } from "./post-stats";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";

type PostsResponse = {
  posts?: AggregatedPost[];
  paging?: {
    page: number;
    totalPages: number;
    totalPosts: number;
    hasNext: boolean;
  };
  summary?: PostStatsSummary;
  error?: string;
};

/** Backend caps a single request's `pageSize` at this value. */
const FETCH_PAGE_SIZE = 500;

type BackendPaging = NonNullable<PostsResponse["paging"]>;

type PeriodValue = "7" | "30" | "90" | "all";

function toDateParam(date: Date) {
  return date.toISOString().slice(0, 10);
}

/**
 * `from`/`to` for the backend's date filter — both ends inclusive, matching
 * `InsightsQueryService.resolveRange`. `null` for "all time" (no filter).
 */
function periodRange(period: PeriodValue): { from: string; to: string } | null {
  if (period === "all") return null;
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - (Number(period) - 1));
  return { from: toDateParam(from), to: toDateParam(to) };
}

const POST_PERIOD_CODEC = choiceFilterCodec<PeriodValue>(["7", "30", "90", "all"]);

export function PostsDashboard() {
  const t = useTranslations("posts.postsDashboard");
  const periodLabels: Record<PeriodValue, string> = {
    "7": t("period7"),
    "30": t("period30"),
    "90": t("period90"),
    all: t("periodAll"),
  };
  const [posts, setPosts] = useState<AggregatedPost[]>([]);
  const [paging, setPaging] = useState<BackendPaging | null>(null);
  const [summary, setSummary] = useState<PostStatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [period, setPeriod] = useUrlFilterState<PeriodValue>("period", "7", POST_PERIOD_CODEC);

  const loadPosts = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      // Reads our own already-synced database (page_post_insights), never
      // live Graph API — so this load is instant and never rate-limited,
      // and carries reach/view counts the old /api/facebook/posts route
      // (a live Graph call with no insights fields) never had.
      //
      // The date filter runs server-side (matching the stat cards' own
      // `summary`, which is summed over every matching post, not just
      // what's loaded). Only the first 500 posts load up front; the rest
      // is fetched 500 at a time via loadMorePosts, once the explorer's
      // own pagination actually reaches the end of what's loaded.
      const range = periodRange(period);
      const params = new URLSearchParams({
        page: "1",
        pageSize: String(FETCH_PAGE_SIZE),
        ...(range ?? {}),
      });
      const json = await apiFetch<PostsResponse>(
        `/api/insights/posts?${params.toString()}`,
        { signal },
      );
      setPosts(json.posts ?? []);
      setPaging(json.paging ?? null);
      setSummary(json.summary ?? null);
    } catch (caughtError) {
      if (caughtError instanceof DOMException && caughtError.name === "AbortError") return;
      setError(caughtError instanceof Error ? caughtError.message : t("loadError"));
      setPosts([]);
      setPaging(null);
      setSummary(null);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [period, t]);

  const loadMorePosts = useCallback(async () => {
    if (!paging?.hasNext || loadingMore) return;
    setLoadingMore(true);
    try {
      const range = periodRange(period);
      const params = new URLSearchParams({
        page: String(paging.page + 1),
        pageSize: String(FETCH_PAGE_SIZE),
        ...(range ?? {}),
      });
      const json = await apiFetch<PostsResponse>(`/api/insights/posts?${params.toString()}`);
      setPosts((previous) => previous.concat(json.posts ?? []));
      setPaging(json.paging ?? null);
    } catch {
      // A failed "load more" leaves the already-loaded posts intact; the
      // user can simply page forward again to retry.
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, paging, period]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the protected internal API after mount
    loadPosts(controller.signal);
    return () => controller.abort();
  }, [loadPosts]);

  function handleExportExcel() {
    downloadWorkbook(`danh-sach-bai-viet-${timestampForFilename()}`, [
      {
        name: t("exportSheetName"),
        rows: posts.map((post, index) => ({
          [t("exportColumns.index")]: index + 1,
          [t("exportColumns.pageName")]: post.pageName,
          [t("exportColumns.createdTime")]: post.createdTime
            ? new Date(post.createdTime).toLocaleString("vi-VN")
            : "",
          [t("exportColumns.contentType")]: post.contentType,
          [t("exportColumns.message")]: post.message ?? "",
          [t("exportColumns.reach")]: post.metrics.reach ?? "",
          [t("exportColumns.views")]: post.metrics.views ?? "",
          [t("exportColumns.reactions")]: post.metrics.reactions ?? "",
          [t("exportColumns.comments")]: post.metrics.comments ?? "",
          [t("exportColumns.shares")]: post.metrics.shares ?? "",
          [t("exportColumns.permalink")]: post.permalinkUrl ?? "",
        })),
      },
    ]);
  }

  return (
    <DashboardShell
      platform="facebook"
      activeItem="posts"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="Tìm Fanpage, bài viết, tin nhắn..."
      mobileTitle={t("mobileTitle")}
      showUpgradeCard
    >
      <main id="main-content" className="mx-auto w-full max-w-[1500px] px-4 py-4 sm:px-6 sm:py-5 lg:px-7">
        <header className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <nav aria-label={t("breadcrumbAriaLabel")} className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-app-ink-muted">
              <Link href="/platforms" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Martech100</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <Link href="/workspace/facebook" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Facebook</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span aria-current="page" className="font-medium text-app-ink">{t("breadcrumbCurrent")}</span>
            </nav>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F1FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
                <DocumentIcon className="h-5 w-5" />
              </span>
              <h1 className="text-[25px] font-bold leading-tight tracking-[-0.035em] text-[#13213A] dark:text-white sm:text-[27px]">{t("title")}</h1>
            </div>
            <p className="mt-1 text-[12px] leading-5 text-app-ink-muted">{t("subtitle")}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
            <label className="relative block w-full shrink-0 sm:w-auto sm:min-w-[152px]">
              <span className="sr-only">{t("periodAriaLabel")}</span>
              <CalendarIcon className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-app-ink-muted" />
              <select value={period} onChange={(event) => setPeriod(event.target.value as PeriodValue)} className="h-9 w-full appearance-none whitespace-nowrap rounded-xl border border-app-border bg-app-field pl-9 pr-8 text-[13px] font-medium text-app-ink outline-none transition hover:border-blue-300 focus:border-app-primary focus:ring-2 focus:ring-app-primary/15">
                <option value="7">{t("period7")}</option>
                <option value="30">{t("period30")}</option>
                <option value="90">{t("period90")}</option>
                <option value="all">{t("periodAll")}</option>
              </select>
              <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" />
            </label>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || posts.length === 0}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-not-allowed disabled:opacity-55"
            >
              <DownloadIcon className="h-4 w-4" />
              {t("exportExcel")}
            </button>
            <button type="button" onClick={() => loadPosts()} disabled={loading} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-app-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-wait disabled:opacity-70">
              <RefreshIcon className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              {loading ? t("loading") : t("reload")}
            </button>
          </div>
        </header>

        <PostStats summary={summary} loading={loading} hasError={Boolean(error)} />

        <div className="mt-4">
          <PostExplorer
            posts={posts}
            loading={loading}
            error={error}
            query={query}
            onQueryChange={setQuery}
            onRetry={() => loadPosts()}
            periodLabel={periodLabels[period]}
            hasMore={paging?.hasNext ?? false}
            loadingMore={loadingMore}
            onLoadMore={loadMorePosts}
          />
        </div>
      </main>
    </DashboardShell>
  );
}
