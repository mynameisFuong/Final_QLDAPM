"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import {
  LuActivity,
  LuArrowLeft,
  LuArrowUpRight,
  LuChevronLeft,
  LuChevronRight,
  LuCircleAlert,
  LuCircleCheck,
  LuLayers,
  LuLink2,
  LuRefreshCw,
  LuSearch,
  LuSparkles,
  LuX,
} from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { useOrganization } from "@/context/OrganizationContext";
import { useAuth } from "@/context/AuthContext";
import { ConnectionManager } from "./connection-manager";
import {
  connectionUrl,
  dedupeRows,
  getPageNumbers,
  needsAttention,
  paginateRows,
  partitionRows,
  platformInfo,
  platforms,
  sources,
  type Connection,
  type Platform,
  type Status,
} from "./connection-sources";

const filters = ["all", ...platforms] as const;
type FilterValue = (typeof filters)[number];
type Result = { rows: Connection[] } | { failed: true };
type Row = Connection & { platform: Platform; key: string };

const PLATFORM_THEME: Record<
  Platform,
  {
    iconBox: string;
    cardAccent: string;
    activePill: string;
  }
> = {
  zalo: {
    iconBox:
      "border-[#0068FF]/25 bg-[#0068FF]/10 dark:border-[#38BDF8]/25 dark:bg-[#0068FF]/15",
    cardAccent: "from-[#0068FF]/15 via-transparent to-transparent",
    activePill: "border-[#0068FF]/50 bg-[#0068FF]/10 text-[#0068FF] dark:text-sky-300",
  },
  facebook: {
    iconBox:
      "border-[#1877F2]/25 bg-[#1877F2]/10 dark:border-[#60A5FA]/25 dark:bg-[#1877F2]/15",
    cardAccent: "from-[#1877F2]/15 via-transparent to-transparent",
    activePill: "border-[#1877F2]/50 bg-[#1877F2]/10 text-[#1877F2] dark:text-blue-300",
  },
  tiktok: {
    iconBox:
      "border-slate-900/15 bg-slate-900/[0.06] dark:border-white/15 dark:bg-white/[0.08]",
    cardAccent: "from-cyan-500/12 via-rose-500/5 to-transparent",
    activePill: "border-slate-900/35 bg-slate-900/10 text-app-ink dark:border-white/30 dark:bg-white/10",
  },
  youtube: {
    iconBox:
      "border-[#FF0000]/20 bg-[#FF0000]/[0.08] dark:border-red-400/25 dark:bg-red-500/15",
    cardAccent: "from-[#FF0000]/12 via-transparent to-transparent",
    activePill: "border-red-500/45 bg-red-500/10 text-red-700 dark:text-red-300",
  },
};

function statusBadgeStyle(status: Status): { pill: string; dot: string } {
  if (needsAttention(status)) {
    return {
      pill: "border border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
      dot: "bg-amber-500",
    };
  }
  if (status === "connected") {
    return {
      pill: "border border-emerald-500/25 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
      dot: "bg-emerald-500",
    };
  }
  if (status === "reconnecting" || status === "checking") {
    return {
      pill: "border border-sky-500/25 bg-sky-500/12 text-sky-800 dark:text-sky-300",
      dot: "bg-sky-500 animate-pulse",
    };
  }
  if (status === "noAccess") {
    return {
      pill: "border border-violet-500/25 bg-violet-500/12 text-violet-800 dark:text-violet-300",
      dot: "bg-violet-500",
    };
  }
  return {
    pill: "border border-app-border bg-app-muted/80 text-app-ink-muted",
    dot: "bg-slate-400 dark:bg-slate-500",
  };
}

export function SocialConnections({
  platform,
  manage,
}: {
  platform?: string;
  manage?: string;
}) {
  const t = useTranslations("platforms.connections");
  const { user, isLoading } = useAuth();
  const activeFilter: FilterValue =
    filters.find((id) => id === platform) ?? "all";
  const managePlatform = platforms.find((id) => id === manage);

  return (
    <div className="min-h-screen bg-app-canvas text-app-ink lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <PlatformHubSidebar
        activeItem="connections"
        activeConnectionSection={managePlatform ?? "all"}
      />
      <main id="main-content" className="min-w-0 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-6xl">
          <header className="relative z-20 mb-6 rounded-2xl border border-app-border bg-app-surface px-5 py-4 shadow-[0_4px_20px_rgba(15,23,42,0.04)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)] sm:px-6 sm:py-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
            >
              <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-[#1D4ED8] via-[#2563EB] to-[#60A5FA]" />
              <div className="absolute inset-0 bg-gradient-to-br from-[#1D4ED8]/[0.07] via-[#3B82F6]/[0.025] to-transparent dark:from-[#3B82F6]/[0.16] dark:via-[#2563EB]/[0.05] dark:to-transparent" />
              <div className="absolute -right-12 -top-14 h-36 w-56 rounded-full bg-[#1D4ED8]/[0.07] blur-3xl dark:bg-[#3B82F6]/[0.14]" />
            </div>

            <div className="relative z-10">
              <nav
                aria-label="Breadcrumb"
                className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-app-ink-muted"
              >
                <Link href="/platforms" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">
                  Martech100
                </Link>
                <LuChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                {managePlatform ? (
                  <>
                    <Link
                      href="/platforms/connections?platform=all"
                      className="inline-flex min-h-[26px] items-center transition hover:text-app-primary"
                    >
                      {t("title")}
                    </Link>
                    <LuChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                    <span aria-current="page" className="font-semibold text-app-ink">
                      {platformInfo[managePlatform].name}
                    </span>
                  </>
                ) : (
                  <span aria-current="page" className="font-semibold text-app-ink">
                    {t("title")}
                  </span>
                )}
              </nav>

              <div className="flex items-start gap-3.5">
                <span className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] shadow-[0_6px_16px_rgba(29,78,216,0.1)] dark:border-[#3B82F6]/30 dark:bg-[#3B82F6]/15 dark:text-[#93C5FD]">
                  <LuLink2 className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h1 className="text-[22px] font-bold leading-[1.22] tracking-[-0.025em] sm:text-[26px]">
                    {t("title")}
                  </h1>
                  <p className="mt-1 max-w-2xl text-[13.5px] leading-[1.52] text-app-ink-muted">
                    {t("subtitle")}
                  </p>
                </div>
              </div>
            </div>
          </header>

          {isLoading ? (
            <div role="status" aria-label={t("loading")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="h-24 animate-pulse rounded-2xl border border-app-border bg-app-surface" />
              ))}
            </div>
          ) : user ? (
            <Suspense
              fallback={
                <div role="status" aria-label={t("loading")} className="h-48 animate-pulse rounded-2xl border border-app-border bg-app-surface" />
              }
            >
              <ConnectionsView
                key={user.id}
                filter={activeFilter}
                platform={managePlatform}
              />
            </Suspense>
          ) : (
            <div className="rounded-2xl border border-app-border bg-app-surface p-8 text-center shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
              <p className="text-sm text-app-ink-muted">Vui lòng đăng nhập để quản lý kết nối nền tảng.</p>
              <Link
                className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-app-primary px-5 text-sm font-semibold text-white transition hover:bg-app-primary-hover"
                href="/login"
              >
                {t("login")}
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function ConnectionsView({
  filter,
  platform,
}: {
  filter: FilterValue;
  platform?: Platform;
}) {
  const t = useTranslations("platforms.connections");
  if (!platform) return <Connections filter={filter} />;
  return (
    <section
      aria-label={t("manageItem", { name: platformInfo[platform].name })}
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-app-border bg-app-raised px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            title={t("backToList")}
            aria-label={t("backToList")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-canvas text-app-ink-muted transition hover:border-blue-500/40 hover:bg-app-muted hover:text-app-ink"
            href={connectionUrl(filter)}
          >
            <LuArrowLeft className="size-4" aria-hidden="true" />
          </Link>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span
              className={`grid size-7 place-items-center rounded-lg border ${PLATFORM_THEME[platform].iconBox}`}
            >
              <PlatformIcon icon={platform} className="size-4" daylight />
            </span>
            <span>{t("managingPlatform", { name: platformInfo[platform].name })}</span>
          </div>
        </div>
        <div
          className="flex flex-wrap items-center gap-1.5 lg:hidden"
          role="navigation"
          aria-label={t("managePlatforms")}
        >
          {platforms.map((id) => (
            <Link
              key={id}
              href={connectionUrl(filter, id)}
              title={platformInfo[id].name}
              aria-label={platformInfo[id].name}
              aria-current={id === platform ? "page" : undefined}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                id === platform
                  ? PLATFORM_THEME[id].activePill
                  : "border-app-border bg-app-canvas text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
              }`}
            >
              <PlatformIcon icon={id} className="size-4" daylight />
            </Link>
          ))}
        </div>
      </div>

      <ConnectionManager key={platform} platform={platform} />
    </section>
  );
}

function Connections({ filter }: { filter: FilterValue }) {
  const t = useTranslations("platforms.connections");
  const router = useRouter();
  const [results, setResults] = useState<Record<string, Result>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const activeController = useRef<AbortController | null>(null);
  const { activeOrg } = useOrganization();
  const orgId = activeOrg?.role === "ADMIN" ? activeOrg.organization.id : undefined;
  const runGeneration = useRef(0);

  const loadSources = useCallback((targets?: readonly Platform[]) => {
    const generation = ++runGeneration.current;
    const targetSet = targets ? new Set(targets) : null;
    if (!targetSet) {
      activeController.current?.abort();
      activeController.current = new AbortController();
      setResults({});
    } else if (
      !activeController.current ||
      activeController.current.signal.aborted
    ) {
      activeController.current = new AbortController();
    }

    const rootSignal = activeController.current.signal;
    const toLoad = targetSet
      ? sources.filter((source) => targetSet.has(source.platform))
      : sources;

    if (targetSet) {
      setResults((current) => {
        const next = { ...current };
        for (const source of toLoad) delete next[source.id];
        return next;
      });
    }

    for (const source of toLoad) {
      const signal = AbortSignal.any([
        rootSignal,
        AbortSignal.timeout(15_000),
      ]);
      const publish = (result: Result) => {
        if (signal.aborted || rootSignal.aborted) return;
        if (!targetSet && runGeneration.current !== generation) return;
        setResults((current) => ({
          ...current,
          [source.id]: result,
        }));
      };
      void source
        .load(signal, orgId)
        .then(
          (rows) => publish({ rows }),
          () => publish({ failed: true }),
        );
    }
  }, [orgId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- independent per-platform data loading triggered on mount
    loadSources();
    return () => {
      activeController.current?.abort();
      activeController.current = null;
    };
  }, [loadSources]);

  const allRows: Row[] = useMemo(
    () =>
      dedupeRows(
        sources.flatMap((source) => {
          const result = results[source.id];
          return result && "rows" in result
            ? result.rows.map((row) => ({
                ...row,
                key: `${source.id}:${row.id}`,
                platform: source.platform,
              }))
            : [];
        }),
      ),
    [results],
  );

  const countByPlatform = useMemo(() => {
    const counts: Record<Platform, number> = {
      zalo: 0,
      facebook: 0,
      tiktok: 0,
      youtube: 0,
    };
    const attentionByPlatform: Record<Platform, number> = {
      zalo: 0,
      facebook: 0,
      tiktok: 0,
      youtube: 0,
    };
    for (const row of allRows) {
      counts[row.platform]++;
      if (needsAttention(row.status)) attentionByPlatform[row.platform]++;
    }
    return { counts, attentionByPlatform };
  }, [allRows]);

  const visibleSources = sources.filter(
    (source) => filter === "all" || source.platform === filter,
  );
  const pending = visibleSources.some((source) => !results[source.id]);
  const failed = [
    ...new Set(
      visibleSources
        .filter((source) => {
          const result = results[source.id];
          return result && "failed" in result;
        })
        .map((source) => source.platform),
    ),
  ];

  const scopedRows = useMemo(
    () =>
      filter === "all"
        ? allRows
        : allRows.filter((row) => row.platform === filter),
    [allRows, filter],
  );

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase("vi");
  const searchedRows = useMemo(() => {
    if (!normalizedSearch) return scopedRows;
    return scopedRows.filter((row) => {
      const label = (row.name || t(`kind.${row.kind}`)).toLocaleLowerCase("vi");
      const kind = t(`kind.${row.kind}`).toLocaleLowerCase("vi");
      return (
        label.includes(normalizedSearch) ||
        kind.includes(normalizedSearch) ||
        row.platform.includes(normalizedSearch)
      );
    });
  }, [normalizedSearch, scopedRows, t]);

  const { attention, remaining } = useMemo(
    () => partitionRows(searchedRows),
    [searchedRows],
  );

  const stats = useMemo(() => {
    const total = scopedRows.length;
    const active = scopedRows.filter((r) => r.status === "connected").length;
    const attn = scopedRows.filter((r) => needsAttention(r.status)).length;
    const other = Math.max(0, total - active - attn);
    return { total, active, attn, other };
  }, [scopedRows]);

  const manage = filter === "all" ? platforms : [filter];

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <section
        aria-label={t("title")}
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <KpiCard
          label={t("stats.total")}
          value={stats.total}
          loading={pending && stats.total === 0}
          icon={<LuLayers className="size-4" aria-hidden="true" />}
          tone="blue"
        />
        <KpiCard
          label={t("stats.active")}
          value={stats.active}
          loading={pending && stats.total === 0}
          icon={<LuCircleCheck className="size-4" aria-hidden="true" />}
          tone="emerald"
        />
        <KpiCard
          label={t("stats.attention")}
          value={stats.attn}
          loading={pending && stats.total === 0}
          icon={<LuCircleAlert className="size-4" aria-hidden="true" />}
          tone={stats.attn > 0 ? "amber" : "slate"}
        />
        <KpiCard
          label={t("stats.other")}
          value={stats.other}
          loading={pending && stats.total === 0}
          icon={<LuActivity className="size-4" aria-hidden="true" />}
          tone="violet"
        />
      </section>

      {/* Filter Pills + Search + Reload Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-app-border bg-app-raised p-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label={t("filter")}
          className="flex flex-wrap gap-1.5"
        >
          {filters.map((id) => {
            const isActive = filter === id;
            const count =
              id === "all" ? allRows.length : countByPlatform.counts[id];
            const hasWarning =
              id === "all"
                ? allRows.some((r) => needsAttention(r.status)) ||
                  failed.length > 0
                : countByPlatform.attentionByPlatform[id] > 0 ||
                  sources.some(
                    (s) =>
                      s.platform === id &&
                      results[s.id] &&
                      "failed" in results[s.id],
                  );
            return (
              <button
                key={id}
                type="button"
                aria-pressed={isActive}
                title={id === "all" ? t("all") : platformInfo[id].name}
                aria-label={
                  id === "all"
                    ? `${t("all")} (${count})`
                    : `${platformInfo[id].name} (${count})`
                }
                onClick={() =>
                  router.replace(connectionUrl(id), { scroll: false })
                }
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  id === "all" ? "px-3" : "px-2.5"
                } ${
                  isActive
                    ? id === "all"
                      ? "border-blue-500/50 bg-blue-500/12 text-blue-700 shadow-xs dark:text-blue-300"
                      : `${PLATFORM_THEME[id].activePill} shadow-xs`
                    : "border-transparent bg-app-canvas/60 text-app-ink-muted hover:border-app-border hover:bg-app-muted hover:text-app-ink"
                }`}
              >
                {id === "all" ? (
                  <span>{t("all")}</span>
                ) : (
                  <PlatformIcon icon={id} className="size-[18px]" daylight />
                )}
                <span className="rounded-full bg-app-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-app-ink-muted">
                  {count}
                </span>
                {hasWarning && (
                  <span
                    className="size-1.5 rounded-full bg-amber-500"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-initial md:w-80">
            <LuSearch
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-app-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t("searchPlaceholder")}
              placeholder={t("searchPlaceholder")}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="h-9 w-full rounded-xl border border-app-border bg-app-canvas pr-8 pl-9 text-xs text-app-ink outline-none transition placeholder:text-app-ink-muted focus:border-blue-500/60 focus:ring-2 focus:ring-blue-500/15 sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
              >
                <LuX className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={Object.keys(results).length < sources.length}
            onClick={() => loadSources()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-app-border bg-app-canvas px-3 text-xs font-semibold text-app-ink transition hover:bg-app-muted disabled:opacity-50 sm:text-sm"
          >
            <LuRefreshCw
              className={`size-3.5 ${pending ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t("refresh")}</span>
          </button>
        </div>
      </div>

      {/* Independent Platform Failure Alert */}
      {failed.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 sm:px-5"
        >
          <span className="flex items-center gap-2 font-medium">
            <LuCircleAlert className="size-4 shrink-0" aria-hidden="true" />
            {t("failed", {
              platforms: failed.map((id) => platformInfo[id].name).join(", "),
            })}
          </span>
          <button
            type="button"
            onClick={() => loadSources(failed)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-600/35 bg-white/80 px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-white dark:bg-black/25 dark:text-amber-100 dark:hover:bg-black/40"
          >
            <LuRefreshCw className="size-3.5" aria-hidden="true" />
            {t("retryFailed")}
          </button>
        </div>
      )}

      {/* Attention Required Group (only when there are items needing action) */}
      {attention.length > 0 && (
        <section
          aria-labelledby="connections-attention"
          className="overflow-hidden rounded-2xl border border-amber-500/40 bg-app-raised shadow-xs"
        >
          <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-amber-500/12 via-amber-500/5 to-transparent px-4 py-3.5 sm:px-5">
            <h2
              id="connections-attention"
              className="flex items-center gap-2 text-sm font-bold sm:text-base"
            >
              <LuCircleAlert
                className="size-5 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span>{t("attention")}</span>
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold tabular-nums text-amber-800 dark:text-amber-200">
                {attention.length}
              </span>
            </h2>
          </div>
          <ConnectionList
            rows={attention}
            filter={filter}
            attention
            resetKey={`${filter}:${normalizedSearch}`}
            defaultPageSize={5}
          />
        </section>
      )}

      {/* Connected Accounts Directory (hidden when empty & not searching/loading) */}
      {(pending ||
        remaining.length > 0 ||
        (Boolean(normalizedSearch) && scopedRows.length > 0)) && (
        <section
          aria-labelledby="connections-list"
          className="overflow-hidden rounded-2xl border border-app-border bg-app-raised shadow-xs"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
            <h2 id="connections-list" className="text-sm font-bold sm:text-base">
              Tài khoản đã kết nối
            </h2>
            {remaining.length > 0 && (
              <span className="rounded-full bg-app-muted px-2.5 py-0.5 text-xs font-semibold tabular-nums text-app-ink-muted">
                {remaining.length}
              </span>
            )}
          </div>
          {remaining.length > 0 && (
            <ConnectionList
              rows={remaining}
              filter={filter}
              resetKey={`${filter}:${normalizedSearch}`}
              defaultPageSize={10}
              pageSizeOptions={[10, 20, 50]}
            />
          )}
          {pending && (
            <div
              role="status"
              className="space-y-2 border-t border-app-border px-4 py-4 sm:px-5"
            >
              <p className="text-sm text-app-ink-muted">{t("loading")}</p>
              <div className="h-12 animate-pulse rounded-xl bg-app-muted/70" />
            </div>
          )}
          {!pending && !remaining.length && normalizedSearch && scopedRows.length > 0 && (
            <div className="border-t border-app-border px-4 py-6 sm:px-5">
              <p className="text-sm text-app-ink-muted">{t("noSearchMatch")}</p>
            </div>
          )}
        </section>
      )}

      {/* Platform Quick-Manage / Setup Launchpad */}
      <section aria-labelledby="connections-manage-platforms" className="pt-1">
        <div className="mb-3 flex items-center gap-2">
          <LuSparkles className="size-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <div>
            <h2
              id="connections-manage-platforms"
              className="text-sm font-bold sm:text-base"
            >
              {t("quickSetupTitle")}
            </h2>
            <p className="text-xs text-app-ink-muted">
              {t("quickSetupSubtitle")}
            </p>
          </div>
        </div>
        <div
          className={`grid gap-3 ${
            manage.length === 1
              ? "sm:grid-cols-2"
              : "sm:grid-cols-2 xl:grid-cols-4"
          }`}
        >
          {manage.map((platform) => {
            const count = countByPlatform.counts[platform];
            const attnCount = countByPlatform.attentionByPlatform[platform];
            const hasFailed = sources.some(
              (s) =>
                s.platform === platform &&
                results[s.id] &&
                "failed" in results[s.id],
            );
            return (
              <Link
                key={platform}
                href={connectionUrl(filter, platform)}
                className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-app-border bg-app-raised p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-blue-500/45 hover:shadow-md"
              >
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b ${PLATFORM_THEME[platform].cardAccent}`}
                  aria-hidden="true"
                />
                <div className="relative">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`grid size-10 place-items-center rounded-xl border ${PLATFORM_THEME[platform].iconBox}`}
                    >
                      <PlatformIcon
                        icon={platform}
                        className="size-5"
                        daylight
                      />
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                        attnCount > 0 || hasFailed
                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                          : "bg-app-muted text-app-ink-muted"
                      }`}
                    >
                      {t("platformCount", { count })}
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm font-bold">
                    {platformInfo[platform].name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-app-ink-muted">
                    {t(`platformTagline.${platform}`)}
                  </p>
                </div>
                <div className="relative mt-4 flex items-center justify-between border-t border-app-border/70 pt-3 text-xs font-semibold text-blue-700 dark:text-blue-300">
                  <span>
                    {count === 0
                      ? t("setupPlatform", { name: platformInfo[platform].name })
                      : t("manage")}
                  </span>
                  <LuArrowUpRight
                    className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon,
  tone,
  loading,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "blue" | "emerald" | "amber" | "violet" | "slate";
  loading?: boolean;
}) {
  const toneClass: Record<typeof tone, string> = {
    blue: "border-blue-500/20 bg-gradient-to-br from-blue-500/10 via-app-raised to-app-raised text-blue-700 dark:text-blue-300",
    emerald:
      "border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-app-raised to-app-raised text-emerald-700 dark:text-emerald-300",
    amber:
      "border-amber-500/35 bg-gradient-to-br from-amber-500/15 via-app-raised to-app-raised text-amber-700 dark:text-amber-300",
    violet:
      "border-violet-500/20 bg-gradient-to-br from-violet-500/10 via-app-raised to-app-raised text-violet-700 dark:text-violet-300",
    slate: "border-app-border bg-app-raised text-app-ink-muted",
  };

  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border p-4 shadow-xs ${toneClass[tone]}`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-current/15 bg-app-canvas/80">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-app-ink-muted">
          {label}
        </p>
        {loading ? (
          <span className="mt-1 block h-6 w-10 animate-pulse rounded bg-app-muted" />
        ) : (
          <p className="mt-0.5 text-xl font-bold tabular-nums text-app-ink">
            {value}
          </p>
        )}
      </div>
    </div>
  );
}

function ConnectionList({
  rows,
  filter,
  attention = false,
  resetKey,
  defaultPageSize = 10,
  pageSizeOptions,
}: {
  rows: Row[];
  filter: FilterValue;
  attention?: boolean;
  resetKey: string;
  defaultPageSize?: number;
  pageSizeOptions?: readonly number[];
}) {
  const t = useTranslations("platforms.connections");
  const [pageState, setPageState] = useState<{ key: string; page: number }>({
    key: resetKey,
    page: 1,
  });
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const requestedPage = pageState.key === resetKey ? pageState.page : 1;
  const setPage = (nextPage: number) =>
    setPageState({ key: resetKey, page: nextPage });

  const { items, currentPage, totalPages, start, end, total } = useMemo(
    () => paginateRows(rows, requestedPage, pageSize),
    [rows, requestedPage, pageSize],
  );
  const pageNumbers = useMemo(
    () => getPageNumbers(currentPage, totalPages),
    [currentPage, totalPages],
  );

  const minPageSize = pageSizeOptions?.length
    ? Math.min(...pageSizeOptions)
    : defaultPageSize;
  const showFooter =
    totalPages > 1 || (Boolean(pageSizeOptions?.length) && total > minPageSize);

  return (
    <>
      <ul className="divide-y divide-app-border border-t border-app-border">
        {items.map((row) => {
          const badge = statusBadgeStyle(row.status);
          const displayName = row.name || t(`kind.${row.kind}`);
          return (
            <li
              key={row.key}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-app-muted/35 sm:px-5"
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-xl border ${PLATFORM_THEME[row.platform].iconBox}`}
              >
                <PlatformIcon icon={row.platform} className="size-[18px]" daylight />
              </span>
              <div className="min-w-36 flex-1">
                <p className="break-words text-sm font-semibold text-app-ink">
                  {displayName}
                </p>
                <p className="text-xs text-app-ink-muted">
                  {platformInfo[row.platform].name} · {t(`kind.${row.kind}`)}{row.ownerName && ` · ${row.ownerName}`}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${badge.pill}`}
              >
                <span
                  className={`size-1.5 rounded-full ${badge.dot}`}
                  aria-hidden="true"
                />
                {t(`status.${row.status}`)}
              </span>
              <Link
                href={row.ownerId ? `/workspace/zalo?member=${encodeURIComponent(row.ownerId)}` : connectionUrl(filter, row.platform)}
                aria-label={t("manageItem", { name: displayName })}
                className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                  attention
                    ? "bg-amber-600 text-white shadow-xs hover:bg-amber-700"
                    : "border border-app-border bg-app-canvas text-app-ink hover:border-blue-500/40 hover:text-blue-700 dark:hover:text-blue-300"
                }`}
              >
                {attention ? t("fixNow") : t("manage")}
                <LuArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>

      {showFooter && (
        <nav
          aria-label={t("pagination.page", { page: currentPage })}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-app-border bg-app-muted/20 px-4 py-3 sm:px-5"
        >
          <div className="flex flex-wrap items-center gap-3 text-xs text-app-ink-muted">
            <span className="tabular-nums">
              {t("pagination.showing", { start, end, total })}
            </span>
            {pageSizeOptions && pageSizeOptions.length > 1 && (
              <label className="inline-flex items-center gap-1.5">
                <span>{t("pagination.perPage")}</span>
                <select
                  aria-label={t("pagination.perPage")}
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-app-border bg-app-canvas px-2 text-xs font-semibold text-app-ink outline-none focus:border-blue-500/60"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
                aria-label={t("pagination.prev")}
                title={t("pagination.prev")}
                className="inline-flex size-8 items-center justify-center rounded-lg border border-app-border bg-app-canvas text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <LuChevronLeft className="size-4" aria-hidden="true" />
              </button>
              {pageNumbers.map((entry, index) =>
                entry === "ellipsis" ? (
                  <span
                    key={`ellipsis-${index}`}
                    className="inline-flex size-8 items-center justify-center text-xs text-app-ink-muted"
                    aria-hidden="true"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    aria-label={t("pagination.page", { page: entry })}
                    aria-current={entry === currentPage ? "page" : undefined}
                    onClick={() => setPage(entry)}
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-semibold tabular-nums transition ${
                      entry === currentPage
                        ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                        : "border-app-border bg-app-canvas text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
                    }`}
                  >
                    {entry}
                  </button>
                ),
              )}
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(currentPage + 1)}
                aria-label={t("pagination.next")}
                title={t("pagination.next")}
                className="inline-flex size-8 items-center justify-center rounded-lg border border-app-border bg-app-canvas text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <LuChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </nav>
      )}
    </>
  );
}
