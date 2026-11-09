"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  GridIcon,
  ListIcon,
  ReportIcon,
  SearchIcon,
  SortIcon,
} from "@/app/workspace/components/icons";
import { formatCompact } from "@/app/components/charts/chart-kit";
import type { FacebookPage, PageSort } from "../types";

function FollowerCount({ page }: { page: FacebookPage }) {
  if (typeof page.followersCount !== "number") {
    return <span className="text-[#A3B0C4] dark:text-slate-600">—</span>;
  }
  return <>{formatCompact(page.followersCount)}</>;
}

/** Reach / views / comments over the trailing 28 days — the window the sort options rank by. */
function PerformanceStats({ page, compact = false }: { page: FacebookPage; compact?: boolean }) {
  const t = useTranslations("channels.fanpageDirectory");
  const itemClass = compact
    ? "inline-flex items-center gap-1 text-[10px] font-medium text-[#64748B] dark:text-slate-400"
    : "inline-flex items-center gap-1 text-[11px] font-medium text-[#52627A] dark:text-slate-300";
  return (
    <div className={`flex items-center ${compact ? "gap-2.5" : "gap-3"}`}>
      <span className={itemClass} title={t("reachTitle")}>R {formatCompact(page.reach28d ?? 0)}</span>
      <span className={itemClass} title={t("viewsTitle")}>V {formatCompact(page.impressions28d ?? 0)}</span>
      <span className={itemClass} title={t("commentsTitle")}>BL {formatCompact(page.comments28d ?? 0)}</span>
    </div>
  );
}

type FanpageDirectoryProps = {
  pages: FacebookPage[];
  loading: boolean;
  error: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  onRetry: () => void;
};

type PageAvatarProps = {
  page: FacebookPage;
  size?: "small" | "large";
};

const avatarColors = [
  "from-orange-100 to-orange-200 text-orange-700 dark:from-orange-900 dark:to-orange-800 dark:text-orange-200",
  "from-violet-100 to-violet-200 text-violet-700 dark:from-violet-900 dark:to-violet-800 dark:text-violet-200",
  "from-emerald-100 to-emerald-200 text-emerald-700 dark:from-emerald-900 dark:to-emerald-800 dark:text-emerald-200",
  "from-amber-100 to-amber-200 text-amber-700 dark:from-amber-900 dark:to-amber-800 dark:text-amber-200",
];

function PageAvatar({ page, size = "small" }: PageAvatarProps) {
  const t = useTranslations("channels.fanpageDirectory");
  const [failed, setFailed] = useState(false);
  const dimension = size === "large" ? "h-16 w-16 text-xl" : "h-9 w-9 text-sm";
  const colorIndex = Array.from(page.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarColors.length;

  if (!page.pictureUrl || failed) {
    return (
      <span
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold ${dimension} ${avatarColors[colorIndex]}`}
      >
        {page.name.trim().charAt(0).toLocaleUpperCase("vi") || "F"}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- URL is returned dynamically by Facebook Graph API
    <img
      src={page.pictureUrl}
      alt={t("avatarAlt", { name: page.name })}
      width={size === "large" ? 64 : 36}
      height={size === "large" ? 64 : 36}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-full bg-slate-100 object-cover ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700 ${dimension}`}
    />
  );
}

function DirectorySkeleton() {
  return (
    <div className="animate-pulse px-4 pb-4 sm:px-5">
      <div className="mb-2 hidden h-10 rounded-xl bg-slate-100 dark:bg-slate-800 md:block" />
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="flex h-[62px] items-center gap-4 border-b border-[#EDF1F7] dark:border-slate-800">
          <div className="h-3 w-5 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-700" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-40 max-w-full rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-3 w-28 rounded bg-slate-100 dark:bg-slate-800" />
          </div>
          <div className="hidden h-7 w-28 rounded-full bg-slate-100 dark:bg-slate-800 md:block" />
          <div className="hidden h-8 w-24 rounded-lg bg-slate-100 dark:bg-slate-800 md:block" />
        </div>
      ))}
    </div>
  );
}

function StatusBadge({ page }: { page: FacebookPage }) {
  const t = useTranslations("channels.fanpageDirectory");
  if (page.isLinked === undefined) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#64748B] dark:bg-slate-800 dark:text-slate-300">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        {t("statusUnverified")}
      </span>
    );
  }

  if (page.isLinked) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        {t("statusConnected")}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      {t("statusNeedsCheck")}
    </span>
  );
}

function SelectField({
  value,
  onChange,
  label,
  children,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full appearance-none rounded-xl border border-[#DCE4F0] bg-white pl-3.5 pr-9 text-[13px] font-medium text-[#31435F] outline-none transition hover:border-[#B9C8DC] focus:border-orange-400 focus:ring-4 focus:ring-orange-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E819C]" />
    </label>
  );
}

function PageDetailsDialog({ page, onClose }: { page: FacebookPage; onClose: () => void }) {
  const t = useTranslations("channels.fanpageDirectory");
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="presentation">
      <button type="button" className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={onClose} aria-label={t("closeDetailsAriaLabel")} />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-details-title"
        className="relative w-full max-w-md rounded-2xl border border-[#E5EBF5] bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
      >
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-orange-600 dark:hover:bg-slate-800"
          aria-label={t("close")}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-4 pr-10">
          <PageAvatar page={page} size="large" />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#8290A8]">{t("detailsLabel")}</p>
            <h2 id="page-details-title" className="mt-1 truncate text-xl font-bold text-[#17243D] dark:text-slate-100">{page.name}</h2>
          </div>
        </div>
        <dl className="mt-6 divide-y divide-[#EDF1F7] rounded-xl border border-[#E5EBF5] px-4 dark:divide-slate-800 dark:border-slate-700">
          <div className="grid grid-cols-[100px_1fr] gap-3 py-3 text-sm">
            <dt className="text-[#71819A]">{t("pageIdLabel")}</dt>
            <dd className="break-all font-medium text-[#263956] dark:text-slate-200">{page.id}</dd>
          </div>
          <div className="grid grid-cols-[100px_1fr] gap-3 py-3 text-sm">
            <dt className="text-[#71819A]">{t("categoryLabel")}</dt>
            <dd className="font-medium text-[#263956] dark:text-slate-200">{page.category || t("uncategorized")}</dd>
          </div>
          <div className="grid grid-cols-[100px_1fr] gap-3 py-3 text-sm">
            <dt className="text-[#71819A]">{t("followerLabel")}</dt>
            <dd className="font-medium text-[#263956] dark:text-slate-200">
              <FollowerCount page={page} />
            </dd>
          </div>
          <div className="grid grid-cols-[100px_1fr] gap-3 py-3 text-sm">
            <dt className="text-[#71819A]">{t("statusLabel")}</dt>
            <dd><StatusBadge page={page} /></dd>
          </div>
          {page.lastSyncedAt && (
            <div className="grid grid-cols-[100px_1fr] gap-3 py-3 text-sm">
              <dt className="text-[#71819A]">{t("lastSyncedLabel")}</dt>
              <dd className="font-medium text-[#263956] dark:text-slate-200">
                {new Intl.DateTimeFormat("vi-VN", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                }).format(new Date(page.lastSyncedAt))}
              </dd>
            </div>
          )}
        </dl>
        <Link
          href={`/workspace/facebook/pages/performance/${page.id}`}
          className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] text-[13px] font-semibold text-white transition hover:bg-[#EA580C]"
        >
          <ReportIcon className="h-4 w-4" />
          {t("viewMetrics")}
        </Link>
        <Link
          href={`https://www.facebook.com/profile.php?id=${page.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1877F2] text-[13px] font-semibold text-white transition hover:bg-[#166FE5]"
        >
          {/* Nếu có icon Facebook: <FacebookIcon className="h-4 w-4" /> */}
          {t("facebookPage")}
        </Link>
      </section>
    </div>
  );
}

export function FanpageDirectory({ pages, loading, error, query, onQueryChange, onRetry }: FanpageDirectoryProps) {
  const t = useTranslations("channels.fanpageDirectory");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<PageSort>("name-asc");
  const [view, setView] = useState<"list" | "grid">("list");
  const [pageSize, setPageSize] = useState(10);
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedPage, setSelectedPage] = useState<FacebookPage | null>(null);

  const categories = useMemo(
    () => Array.from(new Set(pages.map((page) => page.category).filter((value): value is string => Boolean(value)))).sort((a, b) => a.localeCompare(b, "vi")),
    [pages],
  );

  const filteredPages = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("vi");
    const result = pages.filter((page) => {
      const matchesQuery =
        !normalizedQuery ||
        page.name.toLocaleLowerCase("vi").includes(normalizedQuery) ||
        page.id.toLocaleLowerCase("vi").includes(normalizedQuery) ||
        page.category?.toLocaleLowerCase("vi").includes(normalizedQuery);
      const matchesCategory = category === "all" || page.category === category;
      const matchesStatus =
        status === "all" ||
        (status === "linked" && page.isLinked === true) ||
        (status === "needs-check" && page.isLinked === false) ||
        (status === "unknown" && page.isLinked === undefined);
      return Boolean(matchesQuery && matchesCategory && matchesStatus);
    });

    return result.sort((a, b) => {
      if (sort === "name-desc") return b.name.localeCompare(a.name, "vi");
      if (sort === "id-asc") return a.id.localeCompare(b.id, "vi");
      if (sort === "reach-desc") return (b.reach28d ?? 0) - (a.reach28d ?? 0);
      if (sort === "views-desc") return (b.impressions28d ?? 0) - (a.impressions28d ?? 0);
      if (sort === "comments-desc") return (b.comments28d ?? 0) - (a.comments28d ?? 0);
      if (sort === "engagement-desc") return (b.engagements28d ?? 0) - (a.engagements28d ?? 0);
      return a.name.localeCompare(b.name, "vi");
    });
  }, [category, pages, query, sort, status]);

  const totalPageCount = Math.max(1, Math.ceil(filteredPages.length / pageSize));
  const safePageNumber = Math.min(pageNumber, totalPageCount);
  const pageStart = (safePageNumber - 1) * pageSize;
  const visiblePages = filteredPages.slice(pageStart, pageStart + pageSize);
  const resultStart = filteredPages.length === 0 ? 0 : pageStart + 1;
  const resultEnd = Math.min(pageStart + pageSize, filteredPages.length);

  const updateFilter = (callback: () => void) => {
    callback();
    setPageNumber(1);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white shadow-[0_6px_25px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]" aria-labelledby="fanpage-list-title">
      <h2 id="fanpage-list-title" className="sr-only">{t("listTitle")}</h2>
      <div className="grid gap-3 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[minmax(250px,1fr)_180px_190px_auto_205px]">
        <label className="relative block md:col-span-2 xl:col-span-1">
          <span className="sr-only">{t("searchByNameOrId")}</span>
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8190A8]" />
          <input
            type="search"
            value={query}
            onChange={(event) => updateFilter(() => onQueryChange(event.target.value))}
            placeholder={t("searchPlaceholder")}
            className="h-10 w-full rounded-xl border border-transparent bg-[#F5F7FB] pl-10 pr-4 text-[13px] text-[#263956] outline-none transition focus:border-[#FDBA8C] focus:bg-white focus:ring-4 focus:ring-orange-500/10 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-orange-500 dark:focus:bg-slate-900"
          />
        </label>
        <SelectField value={status} onChange={(value) => updateFilter(() => setStatus(value))} label={t("filterStatusLabel")}>
          <option value="all">{t("allStatuses")}</option>
          <option value="linked">{t("statusConnected")}</option>
          <option value="needs-check">{t("statusNeedsCheck")}</option>
          <option value="unknown">{t("statusUnverified")}</option>
        </SelectField>
        <SelectField value={category} onChange={(value) => updateFilter(() => setCategory(value))} label={t("filterCategoryLabel")}>
          <option value="all">{t("allCategories")}</option>
          {categories.map((item) => <option key={item} value={item}>{item}</option>)}
        </SelectField>
        <div className="flex h-10 items-center gap-1 rounded-xl border border-[#DCE4F0] p-1 dark:border-slate-700" aria-label={t("viewModeAriaLabel")}>
          <button
            type="button"
            onClick={() => setView("grid")}
            aria-label={t("gridView")}
            aria-pressed={view === "grid"}
            className={`flex h-8 w-9 items-center justify-center rounded-lg transition ${view === "grid" ? "bg-[#F97316] text-white shadow-sm" : "text-[#64748B] hover:bg-slate-50 dark:hover:bg-slate-800"}`}
          >
            <GridIcon className="h-[17px] w-[17px]" />
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            aria-label={t("listView")}
            aria-pressed={view === "list"}
            className={`flex h-8 w-9 items-center justify-center rounded-lg transition ${view === "list" ? "bg-[#F97316] text-white shadow-sm" : "text-[#64748B] hover:bg-slate-50 dark:hover:bg-slate-800"}`}
          >
            <ListIcon className="h-[18px] w-[18px]" />
          </button>
        </div>
        <label className="relative block">
          <span className="sr-only">{t("sortAriaLabel")}</span>
          <SortIcon className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#52627A]" />
          <select
            value={sort}
            onChange={(event) => updateFilter(() => setSort(event.target.value as PageSort))}
            className="h-10 w-full appearance-none rounded-xl border border-[#DCE4F0] bg-white pl-9 pr-9 text-[13px] font-medium text-[#31435F] outline-none transition focus:border-orange-400 focus:ring-4 focus:ring-orange-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="name-asc">{t("sortNameAsc")}</option>
            <option value="name-desc">{t("sortNameDesc")}</option>
            <option value="id-asc">{t("sortIdAsc")}</option>
            <option value="reach-desc">{t("sortReachDesc")}</option>
            <option value="views-desc">{t("sortViewsDesc")}</option>
            <option value="comments-desc">{t("sortCommentsDesc")}</option>
            <option value="engagement-desc">{t("sortEngagementDesc")}</option>
          </select>
          <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E819C]" />
        </label>
      </div>

      {loading ? (
        <DirectorySkeleton />
      ) : error ? (
        <div className="mx-4 mb-5 flex min-h-52 flex-col items-center justify-center rounded-xl border border-dashed border-rose-200 bg-rose-50/60 px-5 py-10 text-center dark:border-rose-900/70 dark:bg-rose-950/20 sm:mx-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300">!</div>
          <p className="mt-3 font-semibold text-[#17243D] dark:text-slate-100">{t("loadErrorTitle")}</p>
          <p className="mt-1 max-w-md text-sm text-[#71819A] dark:text-slate-400">{error}</p>
          <button type="button" onClick={onRetry} className="mt-4 rounded-xl bg-[#F97316] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#EA580C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600">
            {t("retry")}
          </button>
        </div>
      ) : filteredPages.length === 0 ? (
        <div className="mx-4 mb-5 flex min-h-52 flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] px-5 py-10 text-center dark:border-slate-700 sm:mx-5">
          <SearchIcon className="h-8 w-8 text-[#A0AEC0]" />
          <p className="mt-3 font-semibold text-[#17243D] dark:text-slate-100">{t("emptyTitle")}</p>
          <p className="mt-1 text-sm text-[#71819A] dark:text-slate-400">{t("emptyDescription")}</p>
        </div>
      ) : (
        <>
          {view === "list" && (
            <div className="hidden px-4 sm:px-5 md:block">
              <div className="overflow-hidden rounded-xl border border-[#EDF1F7] dark:border-slate-800">
                <table className="w-full table-fixed border-collapse text-left">
                  <thead className="bg-[#F5F7FB] text-[12px] font-semibold text-[#52627A] dark:bg-slate-800/80 dark:text-slate-300">
                    <tr>
                      <th scope="col" className="w-16 px-3 py-3 text-center">{t("tableIndex")}</th>
                      <th scope="col" className="w-[34%] px-3 py-3">{t("tableFanpage")}</th>
                      <th scope="col" className="px-3 py-3">{t("tableCategory")}</th>
                      <th scope="col" className="w-28 px-3 py-3 text-right">{t("tableFollower")}</th>
                      <th scope="col" className="w-44 px-3 py-3">{t("tablePerformance")}</th>
                      <th scope="col" className="w-36 px-3 py-3">{t("tableStatus")}</th>
                      <th scope="col" className="w-[220px] px-3 py-3">{t("tableActions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                    {visiblePages.map((page, index) => (
                      <tr key={page.id} className="group h-[55px] transition-colors hover:bg-[#FAFBFE] dark:hover:bg-white/[0.025]">
                        <td className="px-3 text-center text-[13px] font-medium text-[#52627A] dark:text-slate-400">{pageStart + index + 1}</td>
                        <td className="px-3 py-1.5">
                          <a
                            className="flex min-w-0 items-center gap-3" 
                            href={`https://www.facebook.com/profile.php?id=${page.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <PageAvatar page={page} />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">{page.name}</p>
                              <p className="mt-0.5 truncate text-[11px] text-[#8290A8] dark:text-slate-400">ID: {page.id}</p>
                            </div>
                          </a>
                        </td>
                        <td className="px-3 py-2 text-[13px] text-[#52627A] dark:text-slate-300"><span className="line-clamp-2">{page.category || t("uncategorized")}</span></td>
                        <td className="px-3 py-2 text-right text-[13px] font-semibold tabular-nums text-[#17243D] dark:text-slate-100">
                          <FollowerCount page={page} />
                        </td>
                        <td className="px-3 py-2"><PerformanceStats page={page} compact /></td>
                        <td className="px-3 py-2"><StatusBadge page={page} /></td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/workspace/facebook/pages/performance/${page.id}`}
                              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#F97316] px-3 text-[12px] font-semibold text-white transition hover:bg-[#EA580C]"
                            >
                              <ReportIcon className="h-3.5 w-3.5" />
                              {t("metricsAction")}
                            </Link>
                            <button type="button" onClick={() => setSelectedPage(page)} className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#FFD0AC] px-3 text-[12px] font-semibold text-[#F97316] transition hover:border-[#F97316] hover:bg-[#FFF7ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 dark:border-orange-500/50 dark:text-orange-300 dark:hover:bg-orange-500/10">
                              {t("detailsAction")}
                              <ChevronRightIcon className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className={`${view === "grid" ? "md:grid" : "md:hidden"} grid gap-3 px-4 sm:grid-cols-2 sm:px-5 xl:grid-cols-3`}>
            {visiblePages.map((page) => (
              <article key={page.id} className="rounded-xl border border-[#E5EBF5] p-4 transition hover:-translate-y-0.5 hover:border-[#C9D9F2] hover:shadow-[0_8px_24px_rgba(28,56,104,0.08)] dark:border-slate-700 dark:hover:border-slate-600">
                <a 
                  className="flex min-w-0 items-center gap-3"
                  href={`https://www.facebook.com/profile.php?id=${page.id}`} 
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <PageAvatar page={page} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold text-[#17243D] dark:text-slate-100">{page.name}</h3>
                    <p className="mt-0.5 truncate text-xs text-[#8290A8]">ID: {page.id}</p>
                  </div>
                </a>
                <div className="mt-3 flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
                  <span className="truncate">{page.category || t("uncategorized")}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-[#17243D] dark:text-slate-100">
                    <FollowerCount page={page} /> {t("followerSuffix")}
                  </span>
                </div>
                <div className="mt-2"><PerformanceStats page={page} compact /></div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EDF1F7] pt-3 dark:border-slate-800">
                  <StatusBadge page={page} />
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/workspace/facebook/pages/performance/${page.id}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F97316] text-white hover:bg-[#EA580C]"
                      aria-label={t("viewMetricsOf", { name: page.name })}
                      title={t("viewMetrics")}
                    >
                      <ReportIcon className="h-4 w-4" />
                    </Link>
                    <button type="button" onClick={() => setSelectedPage(page)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFD0AC] text-[#F97316] hover:bg-[#FFF7ED] focus-visible:outline-2 focus-visible:outline-orange-600 dark:border-orange-500/50 dark:text-orange-300" aria-label={t("viewDetailsOf", { name: page.name })}>
                      <ChevronRightIcon className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <footer className="mt-4 flex flex-col gap-3 border-t border-[#EDF1F7] px-4 py-4 text-[12px] text-[#52627A] dark:border-slate-800 dark:text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p>{t("resultsSummary", {
              start: resultStart,
              end: resultEnd,
              total: filteredPages.length,
            })}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span>{t("showLabel")}</span>
              <SelectField value={String(pageSize)} onChange={(value) => updateFilter(() => setPageSize(Number(value)))} label={t("pageSizeLabel")} className="w-[76px]">
                <option value="10">10</option>
                <option value="20">20</option>
              </SelectField>
              <button type="button" disabled={safePageNumber <= 1} onClick={() => setPageNumber((value) => Math.max(1, value - 1))} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE4F0] text-[#52627A] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800" aria-label={t("previousPage")}>
                <ChevronLeftIcon className="h-4 w-4" />
              </button>
              {Array.from({ length: totalPageCount }, (_, index) => index + 1).slice(Math.max(0, safePageNumber - 3), Math.max(0, safePageNumber - 3) + 5).map((item) => (
                <button key={item} type="button" onClick={() => setPageNumber(item)} aria-current={item === safePageNumber ? "page" : undefined} className={`h-10 min-w-10 rounded-xl border px-3 font-semibold transition ${item === safePageNumber ? "border-[#F97316] bg-[#F97316] text-white shadow-sm" : "border-[#DCE4F0] text-[#52627A] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>
                  {item}
                </button>
              ))}
              <button type="button" disabled={safePageNumber >= totalPageCount} onClick={() => setPageNumber((value) => Math.min(totalPageCount, value + 1))} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE4F0] text-[#52627A] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800" aria-label={t("nextPage")}>
                <ChevronRightIcon className="h-4 w-4" />
              </button>
            </div>
          </footer>
        </>
      )}

      {selectedPage && <PageDetailsDialog page={selectedPage} onClose={() => setSelectedPage(null)} />}
    </section>
  );
}

