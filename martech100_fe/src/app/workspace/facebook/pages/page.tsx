"use client";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Flag } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PageHeader } from "@/app/workspace/components/page-header";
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
        <PageHeader
          platform="facebook"
          className="mb-5"
          icon={<Flag className="h-5 w-5" aria-hidden="true" />}
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "Facebook", href: "/workspace/facebook" },
            { label: t("breadcrumbCurrent") },
          ]}
          title={t("title")}
          description={t("subtitle")}
          meta={
            <span className="inline-flex items-center gap-2 rounded-full border border-app-border bg-app-muted/70 px-2.5 py-1 text-[11.5px] font-medium text-app-ink-muted">
              <span className={`h-2 w-2 shrink-0 rounded-full ${lastUpdated ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"}`} />
              <span>
                {t("lastUpdatedLabel")}:{" "}
                <span className="font-semibold text-app-ink">
                  {lastUpdated ? formatUpdatedAt(lastUpdated) : loading ? t("updating") : t("noData")}
                </span>
              </span>
            </span>
          }
          actions={
            <>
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
            </>
          }
        />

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
