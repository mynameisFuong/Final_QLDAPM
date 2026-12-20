"use client";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  fetchAllFacebookPages,
  fetchPostsSummary,
  resyncFacebookPages,
  type PostsSummary,
} from "../channels-data";
import { FanpageDirectory } from "./fanpage-directory";
import { ChevronRightIcon, DownloadIcon, RefreshIcon, ReportIcon } from "@/app/workspace/components/icons";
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
      mobileTitle={t("breadcrumbCurrent")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 sm:py-6 lg:px-7">
        <header className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <nav aria-label={t("breadcrumbAriaLabel")} className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/" className="transition hover:text-[#F97316]">Martech100</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span aria-current="page" className="text-[#465A78] dark:text-slate-300">{t("breadcrumbCurrent")}</span>
            </nav>
            <h1 className="text-[26px] font-bold leading-tight tracking-[-0.035em] text-[#13213A] dark:text-white sm:text-[28px]">
              {t("title")}
            </h1>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              {t("subtitle")}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex h-12 items-center gap-3 rounded-xl border border-[#E5EBF5] bg-white px-4 shadow-[0_4px_16px_rgba(28,56,104,0.045)] dark:border-slate-800 dark:bg-[#111827]">
              <span className={`h-2.5 w-2.5 rounded-full ${lastUpdated ? "bg-emerald-500 shadow-[0_0_0_6px_rgba(16,185,129,0.10)]" : "bg-slate-300 dark:bg-slate-600"}`} />
              <span className="text-[11px] leading-[1.25] text-[#71819A] dark:text-slate-400">
                <span className="block">{t("lastUpdatedLabel")}</span>
                <span className="font-semibold text-[#354B6B] dark:text-slate-200">
                  {lastUpdated ? formatUpdatedAt(lastUpdated) : loading ? t("updating") : t("noData")}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || pages.length === 0}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-[#E5EBF5] bg-white px-4 text-[13px] font-semibold text-[#52627A] shadow-[0_4px_16px_rgba(28,56,104,0.045)] transition hover:bg-[#F1F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-white/5"
            >
              <DownloadIcon className="h-[18px] w-[18px]" />
              {t("exportExcel")}
            </button>
            <Link
              href="/workspace/facebook/pages/performance"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-[#E5EBF5] bg-white px-4 text-[13px] font-semibold text-[#52627A] shadow-[0_4px_16px_rgba(28,56,104,0.045)] transition hover:bg-[#F1F5FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-white/5"
            >
              <ReportIcon className="h-[18px] w-[18px]" />
              {t("performanceLink")}
            </Link>
            <button
              type="button"
              onClick={handleReload}
              disabled={loading || resyncing}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(37,99,235,0.22)] transition hover:bg-[#EA580C] hover:shadow-[0_10px_22px_rgba(37,99,235,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 disabled:cursor-wait disabled:opacity-70"
            >
              <RefreshIcon className={`h-[18px] w-[18px] ${loading || resyncing ? "animate-spin" : ""}`} />
              {resyncing ? t("syncing") : loading ? t("loading") : t("reload")}
            </button>
          </div>
        </header>

        {syncNote && (
          <p role="status" className="mb-4 text-[12px] text-[#71819A] dark:text-slate-400">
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
