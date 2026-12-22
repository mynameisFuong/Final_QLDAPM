"use client";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { buttonClass } from "@/app/components/ui-primitives";
import {
  fetchAllFacebookPages,
  fetchPostsSummary,
  resyncFacebookPages,
  type PostsSummary,
} from "../channels-data";
import { FanpageDirectory } from "./fanpage-directory";
import { ChevronRightIcon, DownloadIcon, RefreshIcon } from "@/app/workspace/components/icons";
import { StatsCards } from "./stats-cards";
import type { FacebookPage } from "../types";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";

function statusLabel(page: FacebookPage, t: (key: string) => string): string {
  if (page.isLinked === undefined) return t("statusUnverified");
  return page.isLinked ? t("statusConnected") : t("statusNeedsCheck");
}

function formatUpdatedAt(value: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(value)
    .replace(",", "");
}

export default function FacebookPagesPage() {
  const t = useTranslations("channels.page");
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [postsSummary, setPostsSummary] = useState<PostsSummary | null>(null);
  const [resyncing, setResyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const loadPages = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);

    try {
      const [loadedPages, loadedPostsSummary] = await Promise.all([
        fetchAllFacebookPages(signal),
        fetchPostsSummary(signal).catch(() => null),
      ]);
      setPages(loadedPages);
      setPostsSummary(loadedPostsSummary);
      setLastUpdated(new Date());
    } catch (caughtError) {
      if (caughtError instanceof DOMException && caughtError.name === "AbortError") return;
      setError(caughtError instanceof Error ? caughtError.message : t("loadError"));
      setPages([]);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [t]);

  /**
   * The only place this page calls Facebook live: re-syncs every managed
   * Page from the Graph API into the database, then re-reads the database.
   * Everyday loads of this page never hit Graph API — only this button does.
   */
  const handleReload = useCallback(async () => {
    setResyncing(true);
    setSyncNote(null);
    try {
      await resyncFacebookPages();
    } catch (resyncError) {
      setSyncNote(
        resyncError instanceof Error
          ? resyncError.message
          : t("resyncError"),
      );
    } finally {
      setResyncing(false);
    }
    await loadPages();
  }, [loadPages, t]);

  const connectedCount = pages.filter((page) => page.isLinked === true).length;
  const needsCheckCount = pages.filter((page) => page.isLinked !== true).length;

  function handleExportExcel() {
    downloadWorkbook(`danh-sach-fanpage-${timestampForFilename()}`, [
      {
        name: t("exportSheetName"),
        rows: pages.map((page, index) => ({
          [t("exportColumns.index")]: index + 1,
          [t("exportColumns.pageName")]: page.name,
          [t("exportColumns.pageId")]: page.id,
          [t("exportColumns.category")]: page.category ?? "",
          [t("exportColumns.follower")]: page.followersCount ?? "",
          [t("exportColumns.reach28d")]: page.reach28d ?? 0,
          [t("exportColumns.views28d")]: page.impressions28d ?? 0,
          [t("exportColumns.comments28d")]: page.comments28d ?? 0,
          [t("exportColumns.engagement28d")]: page.engagements28d ?? 0,
          [t("exportColumns.status")]: statusLabel(page, t),
        })),
      },
    ]);
  }

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    loadPages(controller.signal);
    return () => controller.abort();
  }, [loadPages]);

  return (
    <DashboardShell
      platform="facebook"
      activeItem="fanpage"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="Tìm Fanpage, bài viết, tin nhắn..."
      mobileTitle={t("breadcrumbCurrent")}
    >
      <main id="main-content" className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 sm:py-6 lg:px-7">
        <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <nav aria-label={t("breadcrumbAriaLabel")} className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-app-ink-muted">
              <Link href="/platforms" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Martech100</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <Link href="/workspace/facebook" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Facebook</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span aria-current="page" className="font-medium text-app-ink">{t("breadcrumbCurrent")}</span>
            </nav>
            <h1 className="text-[24px] font-bold leading-tight tracking-[-0.03em] text-app-ink sm:text-[28px]">
              {t("title")}
            </h1>
            <p className="mt-1 max-w-2xl text-[13px] leading-5 text-app-ink-muted">
              {t("subtitle")}
            </p>
            <p className="mt-1.5 inline-flex items-center gap-2 text-xs text-app-ink-muted">
              <span className={`h-2 w-2 shrink-0 rounded-full ${lastUpdated ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"}`} />
              <span>
                {t("lastUpdatedLabel")}:{" "}
                <span className="font-semibold text-app-ink">
                  {lastUpdated ? formatUpdatedAt(lastUpdated) : loading ? t("updating") : t("noData")}
                </span>
              </span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || pages.length === 0}
              className={buttonClass("secondary", "sm")}
            >
              <DownloadIcon className="h-4 w-4" />
              {t("exportExcel")}
            </button>
            <button
              type="button"
              onClick={handleReload}
              disabled={loading || resyncing}
              className={buttonClass("primary", "sm", "disabled:cursor-wait")}
            >
              <RefreshIcon className={`h-4 w-4 ${loading || resyncing ? "animate-spin" : ""}`} />
              {resyncing ? t("syncing") : loading ? t("loading") : t("reload")}
            </button>
          </div>
        </header>

        {syncNote && (
          <p role="status" className="mb-4 text-[12px] text-app-ink-muted">
            {syncNote}
          </p>
        )}

        <StatsCards
          loading={loading}
          hasError={Boolean(error)}
          totalPages={pages.length}
          connectedCount={connectedCount}
          needsCheckCount={needsCheckCount}
          postsSummary={postsSummary}
        />

        <div className="mt-5">
          <FanpageDirectory
            pages={pages}
            loading={loading}
            error={error}
            query={query}
            onQueryChange={setQuery}
            onRetry={() => loadPages()}
          />
        </div>
      </main>
    </DashboardShell>
  );
}
