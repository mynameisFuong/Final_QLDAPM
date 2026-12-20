"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUrlFilterState, textFilterCodec, listFilterCodec, choiceFilterCodec, jsonFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AlertTriangle, Crown, FileSpreadsheet, Megaphone, Send, Users } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { downloadWorkbook, timestampForFilename } from "@/lib/excel-export";
import { useOrganization } from "@/context/OrganizationContext";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FilterIcon,
  MessageIcon,
  TagIcon,
  UserIcon,
} from "@/app/workspace/components/icons";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  getZaloBulkDashboard,
  getZaloDashboard,
  getZaloDashboardDaily,
  type ZaloBulkDashboard as ZaloBulkDashboardData,
  type ZaloDashboard as ZaloDashboardData,
  type ZaloDashboardDailyPoint,
} from "@/services/organizationsService";
import {
  aggregateZaloChartPoints,
  resolveZaloDateRange,
  ZALO_DATE_RANGE_PRESETS,
  type ZaloChartGranularity,
  type ZaloCustomDateRange,
  type ZaloDateRangePresetId,
} from "./zalo-date-range";

const numberFormat = new Intl.NumberFormat("vi-VN");

/**
 * Fixed-order categorical hues (validated for CVD-safe adjacent contrast —
 * see the dataviz skill's reference palette). Assigned by position, never
 * cycled or re-sorted by value, so a slice always maps to the same color.
 */
const NICK_CHART_COLORS = [
  "#2a78d6", // blue
  "#eb6834", // orange
  "#1baf7a", // aqua
  "#eda100", // yellow
  "#e87ba4", // magenta
  "#008300", // green
  "#4a3aa7", // violet
];
const NICK_CHART_OTHER_COLOR = "#94A3B8"; // neutral gray for the folded "other" slice
/** Beyond this many nicks, the rest fold into one "other" slice. */
const NICK_PIE_MAX_SLICES = 7;

const STATUS_LABEL_KEYS: Record<string, string> = {
  CONNECTED: "statusConnected",
  DISCONNECTED: "statusDisconnected",
  CONNECTING: "statusConnecting",
  WAITING_FOR_QR_SCAN: "statusWaitingQr",
  RECONNECTING: "statusReconnecting",
  EXPIRED: "statusExpired",
};

/** "2026-10-07" -> "07/10", for the daily timeline's x-axis. */
function formatDay(value: string) {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function formatDateTime(value: string | null, t: ReturnType<typeof useTranslations>) {
  if (!value) return t("notSyncedYet");
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

/**
 * A generic "pick zero or more of these" dropdown — empty selection reads as
 * no filter. Used here for both the nick filter and the người phụ trách
 * filter, which share the same {id, label} shape but nothing else.
 */
function MultiSelectFilter({
  icon,
  emptyLabel,
  emptyItemsLabel,
  items,
  selectedIds,
  onChange,
}: {
  icon: React.ReactNode;
  emptyLabel: string;
  emptyItemsLabel: string;
  items: { id: string; label: string }[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function toggle(id: string) {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((value) => value !== id)
        : [...selectedIds, id],
    );
  }

  const selectedLabels = selectedIds
    .map((id) => items.find((item) => item.id === id)?.label)
    .filter((label): label is string => Boolean(label));

  const label =
    selectedLabels.length === 0
      ? emptyLabel
      : selectedLabels.length <= 2
        ? selectedLabels.join(", ")
        : `${selectedLabels.slice(0, 2).join(", ")} +${selectedLabels.length - 2}`;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
          selectedIds.length > 0
            ? "border-blue-300 bg-blue-50 text-[#2563EB] dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
            : "border-[#DCE4F0] text-[#355071] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
        }`}
      >
        {icon}
        <span className="max-w-[180px] truncate">{label}</span>
        <ChevronDownIcon className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 top-[calc(100%+6px)] z-30 max-h-72 w-60 overflow-y-auto rounded-xl border border-[#E5EBF5] bg-white p-1.5 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]"
        >
          <button
            type="button"
            role="option"
            aria-selected={selectedIds.length === 0}
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] dark:text-slate-100 dark:hover:bg-white/5"
          >
            {emptyLabel}
            {selectedIds.length === 0 && <CheckIcon className="h-4 w-4 text-[#2563EB]" />}
          </button>
          {items.length === 0 ? (
            <p className="px-2.5 py-2 text-[12px] text-[#8290A8]">{emptyItemsLabel}</p>
          ) : (
            <>
              <div className="my-1 h-px bg-[#EDF1F7] dark:bg-slate-800" />
              {items.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(item.id)}
                      className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#2563EB] focus:ring-blue-500/30 dark:border-slate-600"
                    />
                    <span className="truncate">{item.label}</span>
                  </label>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  tone: "blue" | "violet" | "emerald" | "amber" | "rose";
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
    violet: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
    emerald: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
    rose: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
  };

  return (
    <article className="dashboard-hover-lift min-h-[120px] rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] sm:p-[18px]">
      <div className="flex items-start gap-4">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] ${tones[tone]}`}>{icon}</span>
        <div className="min-w-0 pt-0.5">
          <p className="text-[13px] font-medium text-[#536784] dark:text-slate-400">{label}</p>
          <p className="mt-0.5 text-[27px] font-bold leading-8 tracking-[-0.04em] text-[#13213A] dark:text-white">{value}</p>
          <p className="mt-1 text-xs leading-4 text-[#71819A] dark:text-slate-400">{detail}</p>
        </div>
      </div>
    </article>
  );
}

const ZALO_THREAD_TYPE_CODEC = choiceFilterCodec<"all" | "USER" | "GROUP">(["all", "USER", "GROUP"]);
const ZALO_DATE_CODEC = choiceFilterCodec<ZaloDateRangePresetId>(["7d", "lastWeek", "28d", "thisMonth", "lastMonth", "thisQuarter", "lastQuarter", "custom"]);
const ZALO_RANGE_CODEC = jsonFilterCodec<ZaloCustomDateRange>();
const ZALO_CHART_CODEC = choiceFilterCodec<ZaloChartGranularity>(["day", "week", "month"]);

export function ZaloDashboard() {
  const t = useTranslations("workspaceZaloDashboard.dashboard");
  const { activeOrg: org, loading: orgLoading } = useOrganization();

  const [tagId, setTagId] = useUrlFilterState("tag", "all", textFilterCodec);
  const [data, setData] = useState<ZaloDashboardData | null>(null);
  const [loadResult, setLoadResult] = useState<{ key: readonly unknown[]; error: string | null } | null>(null);
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);

  // Nick / người phụ trách: client-side filters applied on top of whatever
  // the tag filter already fetched — empty means no filter. Both scope every
  // nick-based section below (table, sender chart, per-nick chart).
  const [accountFilterIds, setAccountFilterIds] = useUrlFilterState("account", [], listFilterCodec);
  const [ownerFilterIds, setOwnerFilterIds] = useUrlFilterState("owner", [], listFilterCodec);
  // Trạng thái kết nối: same scope as the nick/owner filters above.
  const [statusFilterIds, setStatusFilterIds] = useUrlFilterState("status", [], listFilterCodec);
  // Loại hội thoại: only scopes the "Hội thoại nhắn tin nhiều nhất" list
  // below, since message counts aren't split by type anywhere else in this
  // API response — see topContacts, the only field with a real per-type count.
  const [threadTypeFilter, setThreadTypeFilter] = useUrlFilterState("thread", "all", ZALO_THREAD_TYPE_CODEC);

  // Khoảng ngày: scopes every message-count metric server-side (the backend
  // already supported dateFrom/dateTo, just unused by the FE until now),
  // plus the daily timeline chart fetched separately below.
  const [datePreset, setDatePreset] = useUrlFilterState("date", "28d", ZALO_DATE_CODEC);
  const [customDateRange, setCustomDateRange] = useUrlFilterState<ZaloCustomDateRange>("range", {
    from: "",
    to: "",
  }, ZALO_RANGE_CODEC);
  const dateRange = useMemo(
    () => resolveZaloDateRange(datePreset, customDateRange),
    [datePreset, customDateRange],
  );

  const [daily, setDaily] = useState<ZaloDashboardDailyPoint[]>([]);
  const [dailyLoadResult, setDailyLoadResult] = useState<{ key: readonly unknown[]; error: string | null } | null>(null);
  // Derive readiness from the requested scope rather than synchronously
  // resetting state in effects. A previous scope's error is never shown.
  const requestKey = useMemo(() => [org, tagId, dateRange], [org, tagId, dateRange]);
  const dailyRequestKey = useMemo(() => [requestKey, accountFilterIds, ownerFilterIds], [requestKey, accountFilterIds, ownerFilterIds]);
  const loading = loadResult?.key !== requestKey;
  const error = loading ? null : loadResult?.error;
  const dailyLoading = dailyLoadResult?.key !== dailyRequestKey;
  const dailyError = dailyLoading ? null : dailyLoadResult?.error;
  // Re-buckets the already-fetched daily series client-side — no extra
  // request needed to switch how the line chart groups its points.
  const [chartGranularity, setChartGranularity] = useUrlFilterState("chart", "day", ZALO_CHART_CODEC);
  const chartData = useMemo(
    () => aggregateZaloChartPoints(daily, chartGranularity),
    [daily, chartGranularity],
  );
  // Share of the chart's messages that came from bulk campaigns — over the
  // whole selected range, independent of how the line chart is bucketed.
  // `messageCount` is already the total (a bulk send also syncs into the
  // recipient's conversation history like any other message), so this is
  // bulk ÷ total, not bulk ÷ (regular + bulk).
  const bulkSharePercent = useMemo(() => {
    const total = daily.reduce((sum, point) => sum + point.messageCount, 0);
    const totalBulk = daily.reduce((sum, point) => sum + point.bulkMessageCount, 0);
    return total > 0 ? (totalBulk / total) * 100 : 0;
  }, [daily]);

  useEffect(() => {
    if (!org) return;
    let active = true;
    getZaloDashboard(org.organization.id, {
      tagId: tagId === "all" ? undefined : tagId,
      dateFrom: dateRange.from,
      dateTo: dateRange.to,
    })
      .then((result) => {
        if (active) {
          setData(result);
          setLoadResult({ key: requestKey, error: null });
        }
      })
      .catch((err) => {
        if (active) setLoadResult({ key: requestKey, error: err instanceof Error ? err.message : t("loadDashboardError") });
      });
    return () => {
      active = false;
    };
  }, [org, tagId, dateRange, requestKey, t]);

  useEffect(() => {
    if (!org) return;
    let active = true;
    getZaloDashboardDaily(org.organization.id, {
      tagId: tagId === "all" ? undefined : tagId,
      accountIds: accountFilterIds.length > 0 ? accountFilterIds : undefined,
      ownerUserIds: ownerFilterIds.length > 0 ? ownerFilterIds : undefined,
      dateFrom: dateRange.from,
      dateTo: dateRange.to,
    })
      .then((result) => {
        if (active) {
          setDaily(result.daily);
          setDailyLoadResult({ key: dailyRequestKey, error: null });
        }
      })
      .catch((err) => {
        if (active) setDailyLoadResult({ key: dailyRequestKey, error: err instanceof Error ? err.message : t("loadTimelineError") });
      });
    return () => {
      active = false;
    };
  }, [org, tagId, dateRange, accountFilterIds, ownerFilterIds, dailyRequestKey, t]);

  // Gửi hàng loạt: same nick/owner filters and date range as the daily
  // timeline above — the only scope dimension it doesn't get is the
  // connection-status filter, same gap the daily timeline already has
  // (bulk campaigns have no live "connection status" of their own).
  const [bulkData, setBulkData] = useState<ZaloBulkDashboardData | null>(null);
  const [bulkLoadResult, setBulkLoadResult] = useState<{ key: readonly unknown[]; error: string | null } | null>(null);
  const bulkRequestKey = useMemo(
    () => [org, dateRange, accountFilterIds, ownerFilterIds],
    [org, dateRange, accountFilterIds, ownerFilterIds],
  );
  const bulkLoading = bulkLoadResult?.key !== bulkRequestKey;
  const bulkError = bulkLoading ? null : bulkLoadResult?.error;

  useEffect(() => {
    if (!org) return;
    let active = true;
    getZaloBulkDashboard(org.organization.id, {
      accountIds: accountFilterIds.length > 0 ? accountFilterIds : undefined,
      ownerUserIds: ownerFilterIds.length > 0 ? ownerFilterIds : undefined,
      dateFrom: dateRange.from,
      dateTo: dateRange.to,
    })
      .then((result) => {
        if (active) {
          setBulkData(result);
          setBulkLoadResult({ key: bulkRequestKey, error: null });
        }
      })
      .catch((err) => {
        if (active) setBulkLoadResult({ key: bulkRequestKey, error: err instanceof Error ? err.message : t("bulkLoadError") });
      });
    return () => {
      active = false;
    };
  }, [org, dateRange, accountFilterIds, ownerFilterIds, bulkRequestKey, t]);

  // Message-status breakdown (Sent/Failed/Pending/Skipped/Unknown) for the
  // bulk-messaging bar chart. Fixed severity order and status-role colors,
  // same convention as statusChartData below.
  const bulkStatusChartData = useMemo(() => {
    if (!bulkData) return [];
    const order: Array<{ key: "sent" | "failed" | "pending" | "skipped" | "unknown"; labelKey: string; color: string }> = [
      { key: "sent", labelKey: "bulkStatusSent", color: "#0ca30c" },
      { key: "failed", labelKey: "bulkStatusFailed", color: "#d03b3b" },
      { key: "pending", labelKey: "bulkStatusPending", color: "#fab219" },
      { key: "skipped", labelKey: "bulkStatusSkipped", color: "#94A3B8" },
      { key: "unknown", labelKey: "bulkStatusUnknown", color: "#8B5CF6" },
    ];
    return order
      .map(({ key, labelKey, color }) => ({ key, name: t(labelKey), value: bulkData.messages[key], color }))
      .filter((entry) => entry.value > 0);
  }, [bulkData, t]);

  // Every distinct nick / owner in the current dataset, for the two filter
  // dropdowns — derived from the data itself so they never drift out of
  // sync with what's actually on screen.
  const nickOptions = useMemo(
    () =>
      (data?.accounts ?? []).map((account) => ({
        id: account.accountId,
        label: account.name || t("unnamed"),
      })),
    [data, t],
  );
  const ownerOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const account of data?.accounts ?? []) {
      if (account.owner) byId.set(account.owner.userId, account.owner.username ?? account.owner.userId);
    }
    return Array.from(byId.entries()).map(([id, label]) => ({ id, label }));
  }, [data]);
  const ownerByAccountId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const account of data?.accounts ?? []) {
      map.set(account.accountId, account.owner?.userId ?? null);
    }
    return map;
  }, [data]);
  const statusByAccountId = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of data?.accounts ?? []) map.set(account.accountId, account.status);
    return map;
  }, [data]);
  // Every distinct connection status present, for the status filter dropdown.
  const statusOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { id: string; label: string }[] = [];
    for (const account of data?.accounts ?? []) {
      if (seen.has(account.status)) continue;
      seen.add(account.status);
      options.push({ id: account.status, label: STATUS_LABEL_KEYS[account.status] ? t(STATUS_LABEL_KEYS[account.status]) : account.status });
    }
    return options;
  }, [data, t]);

  function passesAccountFilters(accountId: string) {
    if (accountFilterIds.length > 0 && !accountFilterIds.includes(accountId)) return false;
    if (ownerFilterIds.length > 0) {
      const ownerId = ownerByAccountId.get(accountId);
      if (!ownerId || !ownerFilterIds.includes(ownerId)) return false;
    }
    if (statusFilterIds.length > 0) {
      const status = statusByAccountId.get(accountId);
      if (!status || !statusFilterIds.includes(status)) return false;
    }
    return true;
  }

  const accounts = useMemo(() => {
    if (!data) return [];
    const term = search.trim().toLowerCase();
    return data.accounts.filter((account) => {
      if (!passesAccountFilters(account.accountId)) return false;
      if (!term) return true;
      return (
        (account.name ?? "").toLowerCase().includes(term) ||
        (account.owner?.username ?? "").toLowerCase().includes(term)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- passesAccountFilters closes over accountFilterIds/ownerFilterIds/ownerByAccountId, listed directly
  }, [data, search, accountFilterIds, ownerFilterIds, ownerByAccountId, statusFilterIds, statusByAccountId]);

  const distribution = useMemo(() => {
    if (!data) return [];
    return [
      { id: "individual", name: t("individual"), value: data.totals.individualCount, color: "#2563EB" },
      { id: "group", name: t("group"), value: data.totals.groupCount, color: "#8B5CF6" },
    ];
  }, [data, t]);

  const senderChart = useMemo(
    () =>
      (data?.topSenders ?? [])
        .filter((sender) => sender.messageCount > 0 && passesAccountFilters(sender.accountId))
        .slice(0, 8)
        .map((sender) => ({ name: sender.name || t("unnamed"), value: sender.messageCount })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- passesAccountFilters closes over accountFilterIds/ownerFilterIds/ownerByAccountId, listed directly
    [data, accountFilterIds, ownerFilterIds, ownerByAccountId, statusFilterIds, statusByAccountId, t],
  );

  // Every nick's message count, not just the top 8 — a separate chart from
  // "Top nick nhắn tin nhiều nhất" above, which exists to call out leaders
  // rather than show the full spread across the organization.
  const accountMessageChart = useMemo(
    () =>
      (data?.accounts ?? [])
        .filter((account) => account.messageCount > 0 && passesAccountFilters(account.accountId))
        .slice()
        .sort((a, b) => b.messageCount - a.messageCount)
        .map((account) => ({
          id: account.accountId,
          name: account.name || t("unnamed"),
          value: account.messageCount,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- passesAccountFilters closes over accountFilterIds/ownerFilterIds/ownerByAccountId, listed directly
    [data, accountFilterIds, ownerFilterIds, ownerByAccountId, statusFilterIds, statusByAccountId, t],
  );

  // Top conversations by message count — the only place in this API
  // response with a real per-conversation type (USER vs GROUP), so it's the
  // one section the "Cá nhân / Nhóm" filter actually scopes.
  const topConversations = useMemo(
    () =>
      (data?.topContacts ?? [])
        .filter(
          (contact) =>
            (threadTypeFilter === "all" || contact.threadType === threadTypeFilter) &&
            passesAccountFilters(contact.accountId),
        )
        .slice()
        .sort((a, b) => b.messageCount - a.messageCount),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- passesAccountFilters closes over accountFilterIds/ownerFilterIds/ownerByAccountId, listed directly
    [data, threadTypeFilter, accountFilterIds, ownerFilterIds, ownerByAccountId, statusFilterIds, statusByAccountId],
  );
  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of data?.accounts ?? []) {
      map.set(account.accountId, account.name || t("unnamed"));
    }
    return map;
  }, [data, t]);

  // Which nicks (accountIds) each owner has in this dashboard's scope — a
  // tag belongs to the owner, not to one nick, so passing the account/status
  // filters means at least one of the owner's own nicks passes them.
  const accountIdsByOwner = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const account of data?.accounts ?? []) {
      if (!account.owner) continue;
      const list = map.get(account.owner.userId) ?? [];
      list.push(account.accountId);
      map.set(account.owner.userId, list);
    }
    return map;
  }, [data]);

  function passesOwnerFilters(ownerId: string) {
    if (ownerFilterIds.length > 0 && !ownerFilterIds.includes(ownerId)) return false;
    const ownedAccountIds = accountIdsByOwner.get(ownerId) ?? [];
    return ownedAccountIds.some((accountId) => passesAccountFilters(accountId));
  }

  // Connection-status breakdown of the nicks currently in scope (every nick
  // filter applies, including the status filter itself — selecting one
  // status just narrows this to that one bar, which is expected). Fixed
  // severity order and status-role colors, never re-sorted by count, so a
  // bar's color and position always mean the same status.
  const statusChartData = useMemo(() => {
    const colorByStatus: Record<string, string> = {
      CONNECTED: "#0ca30c", // good
      CONNECTING: "#fab219", // warning
      RECONNECTING: "#fab219", // warning
      WAITING_FOR_QR_SCAN: "#fab219", // warning
      DISCONNECTED: "#ec835a", // serious
      EXPIRED: "#d03b3b", // critical
    };
    const order = [
      "CONNECTED",
      "CONNECTING",
      "RECONNECTING",
      "WAITING_FOR_QR_SCAN",
      "DISCONNECTED",
      "EXPIRED",
    ];
    const countByStatus = new Map<string, number>();
    for (const account of accounts) {
      countByStatus.set(account.status, (countByStatus.get(account.status) ?? 0) + 1);
    }
    return order
      .filter((status) => (countByStatus.get(status) ?? 0) > 0)
      .map((status) => ({
        status,
        name: STATUS_LABEL_KEYS[status] ? t(STATUS_LABEL_KEYS[status]) : status,
        value: countByStatus.get(status) ?? 0,
        color: colorByStatus[status] ?? "#94A3B8",
      }));
  }, [accounts, t]);

  // Conversation count per tag — tags are scoped per user, shared across
  // every nick they own, so the same tag name can still appear more than
  // once across different org members; the owner's name disambiguates each
  // bar in that case.
  const tagChartData = useMemo(
    () =>
      (data?.tags ?? [])
        .filter((tag) => tag.conversationCount > 0 && passesOwnerFilters(tag.ownerId))
        .map((tag) => ({
          id: tag.id,
          name: tag.ownerUsername ? `${tag.name} · ${tag.ownerUsername}` : tag.name,
          value: tag.conversationCount,
          color: tag.color,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- passesOwnerFilters closes over accountFilterIds/ownerFilterIds/accountIdsByOwner/statusFilterIds/statusByAccountId, listed directly
    [data, accountIdsByOwner, accountFilterIds, ownerFilterIds, statusFilterIds, statusByAccountId],
  );

  // Same data as a pie: fixed-order categorical colors per slice, with
  // anything past the first few nicks folded into one "Khác" slice so the
  // pie stays readable once an org has more nicks than distinct hues.
  const accountMessagePie = useMemo(() => {
    const leading = accountMessageChart
      .slice(0, NICK_PIE_MAX_SLICES)
      .map((entry, index) => ({
        ...entry,
        color: NICK_CHART_COLORS[index % NICK_CHART_COLORS.length],
      }));
    const rest = accountMessageChart.slice(NICK_PIE_MAX_SLICES);
    const restTotal = rest.reduce((sum, entry) => sum + entry.value, 0);
    return restTotal > 0
      ? [
          ...leading,
          { id: "other", name: t("other"), value: restTotal, color: NICK_CHART_OTHER_COLOR },
        ]
      : leading;
  }, [accountMessageChart, t]);
  const accountMessagePieTotal = accountMessagePie.reduce(
    (sum, entry) => sum + entry.value,
    0,
  );

  // Each nick's share of the organization's total messages, for the
  // percentage column in the accounts table below.
  const totalMessageCount = data?.totals.messageCount ?? 0;
  const messageShareByAccountId = useMemo(() => {
    const shares = new Map<string, number>();
    for (const account of data?.accounts ?? []) {
      shares.set(
        account.accountId,
        totalMessageCount > 0 ? (account.messageCount / totalMessageCount) * 100 : 0,
      );
    }
    return shares;
  }, [data, totalMessageCount]);

  /** One workbook — every section currently on screen, respecting whatever filters are active. */
  function handleExportExcel() {
    if (!data) return;

    const nickLabel =
      accountFilterIds.length > 0
        ? accountFilterIds
            .map((id) => nickOptions.find((option) => option.id === id)?.label ?? id)
            .join(", ")
        : t("allNicks");
    const ownerLabel =
      ownerFilterIds.length > 0
        ? ownerFilterIds
            .map((id) => ownerOptions.find((option) => option.id === id)?.label ?? id)
            .join(", ")
        : t("allOwners");
    const tagLabel =
      tagId === "all" ? t("exportAllTags") : data.tags.find((tag) => tag.id === tagId)?.name ?? tagId;

    downloadWorkbook(`dashboard-zalo-${timestampForFilename()}`, [
      {
        name: t("exportOverviewSheet"),
        rows: [
          { [t("exportMetric")]: t("exportDateRange"), [t("exportValue")]: t("exportDateRangeValue", { from: dateRange.from, to: dateRange.to }) },
          { [t("exportMetric")]: t("exportTag"), [t("exportValue")]: tagLabel },
          { [t("exportMetric")]: t("exportNick"), [t("exportValue")]: nickLabel },
          { [t("exportMetric")]: t("exportOwner"), [t("exportValue")]: ownerLabel },
          { [t("exportMetric")]: t("exportAccountCount"), [t("exportValue")]: data.totals.accountCount },
          { [t("exportMetric")]: t("exportIndividualCount"), [t("exportValue")]: data.totals.individualCount },
          { [t("exportMetric")]: t("exportGroupCount"), [t("exportValue")]: data.totals.groupCount },
          { [t("exportMetric")]: t("exportTotalMessages"), [t("exportValue")]: data.totals.messageCount },
        ],
      },
      {
        name: t("exportDailySheet"),
        rows: daily.map((point) => ({
          [t("exportDate")]: point.date,
          [t("exportMessages")]: point.messageCount,
          [t("exportBulkMessages")]: point.bulkMessageCount,
        })),
      },
      {
        name: t("exportAccountsSheet"),
        rows: accounts.map((account) => ({
          [t("exportAccountName")]: account.name || t("unnamed"),
          [t("exportOwnerColumn")]: account.owner?.username ?? "—",
          [t("exportStatusColumn")]: STATUS_LABEL_KEYS[account.status] ? t(STATUS_LABEL_KEYS[account.status]) : account.status,
          [t("exportIndividualColumn")]: account.individualCount,
          [t("exportGroupColumn")]: account.groupCount,
          [t("exportSentMessagesColumn")]: account.messageCount,
          [t("exportMessageShareColumn")]: Number(
            (messageShareByAccountId.get(account.accountId) ?? 0).toFixed(1),
          ),
          [t("exportLastSyncColumn")]: formatDateTime(account.lastSyncedAt, t),
        })),
      },
      {
        name: t("exportTopConversationsSheet"),
        rows: topConversations.map((contact) => ({
          [t("exportConversationColumn")]: contact.name || t("unnamed"),
          [t("exportTypeColumn")]: contact.threadType === "GROUP" ? t("group") : t("individual"),
          [t("exportNick")]: accountNameById.get(contact.accountId) ?? "—",
          [t("exportSentMessagesColumn")]: contact.messageCount,
          [t("exportLastMessageColumn")]: formatDateTime(contact.lastMessageAt, t),
        })),
      },
      {
        name: t("exportStatusSheet"),
        rows: statusChartData.map((entry) => ({
          [t("exportStatusColumn")]: entry.name,
          [t("exportAccountCountColumn")]: entry.value,
        })),
      },
      {
        name: t("exportTagDistributionSheet"),
        rows: tagChartData.map((entry) => ({
          [t("exportTag")]: entry.name,
          [t("exportConversationCountColumn")]: entry.value,
        })),
      },
    ]);
  }

  return (
    <DashboardShell
      platform="zalo"
      activeItem="dashboard"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="dashboard-reveal mb-4 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <nav aria-label={t("breadcrumbAriaLabel")} className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
              <Link href="/" className="transition hover:text-[#2563EB]">{t("breadcrumbHome")}</Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span aria-current="page" className="text-[#465A78] dark:text-slate-300">{t("breadcrumbCurrent")}</span>
            </nav>
            <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em] text-[#13213A] dark:text-white sm:text-[28px]">{t("heading")}</h1>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              {t("headingDescription")}
            </p>
          </div>
          {data && (
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DCE4F0] bg-white px-3 text-xs font-semibold text-[#355071] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-white/5"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                {t("exportExcel")}
              </button>
              {data.tags.length > 0 && (
                <label className="relative block w-full sm:w-[220px]">
                  <span className="sr-only">{t("filterByTagAriaLabel")}</span>
                  <TagIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#52627A] dark:text-slate-400" />
                  <select
                    value={tagId}
                    onChange={(event) => setTagId(event.target.value)}
                    className="h-9 w-full appearance-none rounded-lg border border-[#DCE4F0] bg-white pl-8 pr-5 text-xs font-semibold text-[#31435F] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value="all">{t("allTagsOption")}</option>
                    {data.tags.map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.name} ({tag.conversationCount})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </header>

        {!orgLoading && !org && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-[#DCE4F0] bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-[#111827]">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"><Users className="h-6 w-6" /></span>
            <p className="text-sm font-semibold text-[#17243D] dark:text-white">{t("noOrgTitle")}</p>
            <p className="max-w-sm text-xs text-[#71819A] dark:text-slate-400">{t("noOrgDescription")}</p>
            <Link href="/settings?tab=organizations" className="mt-1 inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white shadow-[0_6px_14px_rgba(37,99,235,0.16)] transition hover:bg-[#1D4ED8]">
              {t("openOrgSettings")}
            </Link>
          </div>
        )}

        {error && (
          <p role="alert" className="mb-3 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </p>
        )}

        {org && (
          <>
            {/* Not `.dashboard-reveal`: that class's entrance animation creates
                its own stacking context, which trapped the dropdown panels'
                z-index below the metrics section that follows in the DOM. */}
            <div className="relative z-20 mb-4 flex flex-wrap items-center gap-2">
              <MultiSelectFilter
                icon={<MessageIcon className="h-3.5 w-3.5" />}
                emptyLabel={t("allNicks")}
                emptyItemsLabel={t("noNicksYet")}
                items={nickOptions}
                selectedIds={accountFilterIds}
                onChange={setAccountFilterIds}
              />
              <MultiSelectFilter
                icon={<UserIcon className="h-3.5 w-3.5" />}
                emptyLabel={t("allOwners")}
                emptyItemsLabel={t("noOwnersYet")}
                items={ownerOptions}
                selectedIds={ownerFilterIds}
                onChange={setOwnerFilterIds}
              />
              <MultiSelectFilter
                icon={<FilterIcon className="h-3.5 w-3.5" />}
                emptyLabel={t("allStatuses")}
                emptyItemsLabel={t("noStatusesYet")}
                items={statusOptions}
                selectedIds={statusFilterIds}
                onChange={setStatusFilterIds}
              />
              <label className="relative block">
                <span className="sr-only">{t("dateRangeAriaLabel")}</span>
                <select
                  value={datePreset}
                  onChange={(event) => setDatePreset(event.target.value as ZaloDateRangePresetId)}
                  className="h-9 appearance-none rounded-lg border border-[#DCE4F0] bg-white pl-3 pr-7 text-xs font-semibold text-[#355071] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  {ZALO_DATE_RANGE_PRESETS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8290A8]" />
              </label>
              {datePreset === "custom" && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label={t("fromDateAriaLabel")}
                    value={customDateRange.from}
                    max={customDateRange.to || undefined}
                    onChange={(event) =>
                      setCustomDateRange((previous) => ({ ...previous, from: event.target.value }))
                    }
                    className="h-9 rounded-lg border border-[#DCE4F0] bg-white px-2.5 text-xs font-semibold text-[#355071] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  />
                  <span className="text-xs text-[#8290A8]">—</span>
                  <input
                    type="date"
                    aria-label={t("toDateAriaLabel")}
                    value={customDateRange.to}
                    min={customDateRange.from || undefined}
                    onChange={(event) =>
                      setCustomDateRange((previous) => ({ ...previous, to: event.target.value }))
                    }
                    className="h-9 rounded-lg border border-[#DCE4F0] bg-white px-2.5 text-xs font-semibold text-[#355071] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  />
                </div>
              )}
            </div>

            <section aria-label={t("overviewMetricsAriaLabel")} className="dashboard-stagger grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label={t("metricNickLabel")}
                value={loading ? "…" : numberFormat.format(data?.totals.accountCount ?? 0)}
                detail={t("metricNickDetail")}
                icon={<MessageIcon className="h-6 w-6" />}
                tone="blue"
              />
              <MetricCard
                label={t("metricIndividualLabel")}
                value={loading ? "…" : numberFormat.format(data?.totals.individualCount ?? 0)}
                detail={tagId === "all" ? t("metricIndividualDetailAll") : t("metricIndividualDetailTag")}
                icon={<UserIcon className="h-6 w-6" />}
                tone="violet"
              />
              <MetricCard
                label={t("metricGroupLabel")}
                value={loading ? "…" : numberFormat.format(data?.totals.groupCount ?? 0)}
                detail={tagId === "all" ? t("metricGroupDetailAll") : t("metricGroupDetailTag")}
                icon={<Users className="h-6 w-6" />}
                tone="amber"
              />
              <MetricCard
                label={t("metricMessagesLabel")}
                value={loading ? "…" : numberFormat.format(data?.totals.messageCount ?? 0)}
                detail={t("metricMessagesDetail")}
                icon={<Crown className="h-6 w-6" />}
                tone="emerald"
              />
            </section>

            <section className="mt-5 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                    {t("messagesByDayPrefix")}{" "}
                    {chartGranularity === "day" ? t("granularityDay") : chartGranularity === "week" ? t("granularityWeek") : t("granularityMonth")}
                  </h2>
                  <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">
                    {formatDay(dateRange.from)} – {formatDay(dateRange.to)}
                    {!dailyLoading && !dailyError && daily.length > 0 && (
                      <>
                        {" · "}
                        {t("bulkShareOfMessages", { percent: bulkSharePercent.toFixed(1) })}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg bg-[#F5F7FB] p-1 text-[12px] font-semibold dark:bg-slate-800">
                  {(
                    [
                      { value: "day", label: t("granularityDayOption") },
                      { value: "week", label: t("granularityWeekOption") },
                      { value: "month", label: t("granularityMonthOption") },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setChartGranularity(option.value)}
                      className={`rounded-md px-3 py-1.5 transition ${
                        chartGranularity === option.value
                          ? "bg-white text-[#2563EB] shadow-sm dark:bg-slate-700 dark:text-blue-300"
                          : "text-[#71819A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-5 h-[240px] w-full">
                {dailyError ? (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-rose-200 text-center text-sm text-rose-600 dark:border-rose-900/50 dark:text-rose-300">{dailyError}</div>
                ) : dailyLoading ? (
                  <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                ) : chartData.some((point) => point.messageCount > 0 || point.bulkMessageCount > 0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
                      <CartesianGrid stroke="#E9EEF6" strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          // `messageCount` is already the day's total — a bulk
                          // send also syncs into the recipient's conversation
                          // history like any other message — so the share
                          // below is bulk ÷ total, not bulk ÷ (total + bulk).
                          const total = Number(payload.find((entry) => entry.dataKey === "messageCount")?.value ?? 0);
                          const bulk = Number(payload.find((entry) => entry.dataKey === "bulkMessageCount")?.value ?? 0);
                          const bulkPercent = total > 0 ? (bulk / total) * 100 : 0;
                          return (
                            <div className="rounded-lg border border-[#E4EAF4] bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-800">
                              <p className="font-semibold text-[#17243D] dark:text-white">{label}</p>
                              <p className="mt-1 text-[#2563EB]">
                                {t("tooltipMessages")}: {numberFormat.format(total)}
                              </p>
                              <p className="text-[#eb6834]">
                                {t("tooltipBulkMessages")}: {numberFormat.format(bulk)}
                                {total > 0 ? ` (${bulkPercent.toFixed(1)}%)` : ""}
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Legend
                        formatter={(value) => (value === "bulkMessageCount" ? t("legendBulkMessages") : t("legendMessages"))}
                        wrapperStyle={{ fontSize: 12 }}
                      />
                      <Line type="monotone" dataKey="messageCount" name="messageCount" stroke="#2563EB" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                      <Line type="monotone" dataKey="bulkMessageCount" name="bulkMessageCount" stroke="#eb6834" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("noMessagesInRange")}</div>
                )}
              </div>
            </section>

            <section className="mt-5 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("bulkSectionTitle")}</h2>
                  <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("bulkSectionDescription")}</p>
                </div>
                <Link
                  href="/workspace/zalo/bulk-messaging/history"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DCE4F0] bg-white px-3 text-xs font-semibold text-[#355071] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-white/5"
                >
                  <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("bulkViewHistory")}
                </Link>
              </div>

              {bulkError ? (
                <p role="alert" className="mt-4 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                  {bulkError}
                </p>
              ) : (
                <>
                  <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                    <MetricCard
                      label={t("bulkMetricTotalLabel")}
                      value={bulkLoading ? "…" : numberFormat.format(bulkData?.messages.total ?? 0)}
                      detail={t("bulkMetricTotalDetail")}
                      icon={<Send className="h-6 w-6" />}
                      tone="blue"
                    />
                    <MetricCard
                      label={t("bulkMetricSentLabel")}
                      value={bulkLoading ? "…" : numberFormat.format(bulkData?.messages.sent ?? 0)}
                      detail={
                        bulkLoading || !bulkData || bulkData.messages.total === 0
                          ? t("bulkMetricNoData")
                          : t("bulkMetricSentDetail", {
                              percent: ((bulkData.messages.sent / bulkData.messages.total) * 100).toFixed(1),
                            })
                      }
                      icon={<CheckIcon className="h-6 w-6" />}
                      tone="emerald"
                    />
                    <MetricCard
                      label={t("bulkMetricFailedLabel")}
                      value={bulkLoading ? "…" : numberFormat.format(bulkData?.messages.failed ?? 0)}
                      detail={
                        bulkLoading || !bulkData || bulkData.messages.total === 0
                          ? t("bulkMetricNoData")
                          : t("bulkMetricFailedDetail", {
                              percent: ((bulkData.messages.failed / bulkData.messages.total) * 100).toFixed(1),
                            })
                      }
                      icon={<AlertTriangle className="h-6 w-6" />}
                      tone="rose"
                    />
                    <MetricCard
                      label={t("bulkMetricCampaignsLabel")}
                      value={
                        bulkLoading
                          ? "…"
                          : `${numberFormat.format(bulkData?.campaigns.running ?? 0)}/${numberFormat.format(bulkData?.campaigns.total ?? 0)}`
                      }
                      detail={t("bulkMetricCampaignsDetail")}
                      icon={<Megaphone className="h-6 w-6" />}
                      tone="violet"
                    />
                  </div>

                  <div className="mt-5 grid gap-5 lg:grid-cols-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#17243D] dark:text-white">{t("bulkMessagesByStatusTitle")}</h3>
                      <div
                        className="mt-3 w-full"
                        style={{ height: Math.max(140, bulkStatusChartData.length * 40) }}
                      >
                        {bulkLoading ? (
                          <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                        ) : bulkStatusChartData.length > 0 ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={bulkStatusChartData} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }}>
                              <CartesianGrid stroke="#E9EEF6" strokeDasharray="3 4" horizontal={false} />
                              <XAxis type="number" tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                              <YAxis type="category" dataKey="name" width={100} tick={{ fill: "#52627A", fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip formatter={(value) => numberFormat.format(Number(value ?? 0))} />
                              <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                                {bulkStatusChartData.map((entry) => (
                                  <Cell key={entry.key} fill={entry.color} />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("bulkNoMessagesYet")}</div>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#17243D] dark:text-white">{t("bulkRecipientsTitle")}</h3>
                      <div className="mt-3 space-y-2.5 rounded-xl border border-[#EDF1F7] p-4 dark:border-slate-800">
                        {(
                          [
                            { label: t("bulkRecipientsTotal"), value: bulkData?.recipients.total ?? 0 },
                            { label: t("bulkRecipientsSuccess"), value: bulkData?.recipients.success ?? 0 },
                            { label: t("bulkRecipientsFailed"), value: bulkData?.recipients.failed ?? 0 },
                            { label: t("bulkRecipientsPending"), value: bulkData?.recipients.pending ?? 0 },
                          ] as const
                        ).map((row) => (
                          <div key={row.label} className="flex items-center justify-between text-xs">
                            <span className="text-[#65748D] dark:text-slate-400">{row.label}</span>
                            <strong className="text-[#34465F] dark:text-slate-200">
                              {bulkLoading ? "…" : numberFormat.format(row.value)}
                            </strong>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </section>

            <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
              <article className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("topSendersTitle")}</h2>
                    <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("topSendersDescription")}</p>
                  </div>
                  <Crown className="h-5 w-5 text-amber-500" />
                </div>
                <div className="mt-5 h-[260px] w-full">
                  {loading ? (
                    <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ) : senderChart.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={senderChart} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }}>
                        <CartesianGrid stroke="#E9EEF6" strokeDasharray="3 4" horizontal={false} />
                        <XAxis type="number" tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <YAxis type="category" dataKey="name" width={120} tick={{ fill: "#52627A", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(value) => numberFormat.format(Number(value ?? 0))} />
                        <Bar dataKey="value" radius={[0, 6, 6, 0]} fill="#2563EB" />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("noMessagesMatchFilter")}</div>
                  )}
                </div>
              </article>

              <article className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("individualGroupTitle")}</h2>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("individualGroupDescription")}</p>
                <div className="relative mt-3 h-[200px]">
                  {loading ? (
                    <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ) : distribution.some((item) => item.value > 0) ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={distribution} dataKey="value" nameKey="name" innerRadius={58} outerRadius={82} paddingAngle={2} stroke="none">
                          {distribution.map((item) => <Cell key={item.id} fill={item.color} />)}
                        </Pie>
                        <Tooltip formatter={(value) => numberFormat.format(Number(value ?? 0))} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="absolute left-1/2 top-1/2 h-[164px] w-[164px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[24px] border-slate-200 dark:border-slate-700" />
                  )}
                </div>
                <div className="mt-3 space-y-2">
                  {distribution.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex items-center gap-2 text-[#65748D] dark:text-slate-400">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.name}
                      </span>
                      <strong className="text-[#34465F] dark:text-slate-200">{numberFormat.format(item.value)}</strong>
                    </div>
                  ))}
                </div>
              </article>
            </section>

            <section className="mt-5 grid gap-5 xl:grid-cols-2">
              <article className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("connectionStatusTitle")}</h2>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("connectionStatusDescription")}</p>
                <div
                  className="mt-4 w-full"
                  style={{ height: Math.max(140, statusChartData.length * 40) }}
                >
                  {loading ? (
                    <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ) : statusChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={statusChartData} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }}>
                        <CartesianGrid stroke="#E9EEF6" strokeDasharray="3 4" horizontal={false} />
                        <XAxis type="number" tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <YAxis type="category" dataKey="name" width={120} tick={{ fill: "#52627A", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(value) => numberFormat.format(Number(value ?? 0))} />
                        <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                          {statusChartData.map((entry) => (
                            <Cell key={entry.status} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("noAccountsMatchFilter")}</div>
                  )}
                </div>
              </article>

              <article className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("tagDistributionTitle")}</h2>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("tagDistributionDescription")}</p>
                <div
                  className="mt-4 w-full"
                  style={{ height: Math.max(140, tagChartData.length * 40) }}
                >
                  {loading ? (
                    <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ) : tagChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={tagChartData} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }}>
                        <CartesianGrid stroke="#E9EEF6" strokeDasharray="3 4" horizontal={false} />
                        <XAxis type="number" tick={{ fill: "#8492A8", fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <YAxis type="category" dataKey="name" width={140} tick={{ fill: "#52627A", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(value) => numberFormat.format(Number(value ?? 0))} />
                        <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                          {tagChartData.map((entry) => (
                            <Cell key={entry.id} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("noTagsMatchFilter")}</div>
                  )}
                </div>
              </article>
            </section>

            <section className="mt-5 grid gap-5 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827] lg:grid-cols-[minmax(0,1fr)_minmax(200px,260px)]">
              <div>
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("messagesPerNickTitle")}</h2>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("messagesPerNickDescription")}</p>
                <div className="relative mt-4 h-[280px]">
                  {loading ? (
                    <div className="h-full animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                  ) : accountMessagePie.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={accountMessagePie}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={70}
                          outerRadius={110}
                          paddingAngle={2}
                          stroke="none"
                        >
                          {accountMessagePie.map((entry) => (
                            <Cell key={entry.id} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value, name) => [
                            `${numberFormat.format(Number(value ?? 0))} (${(
                              (Number(value ?? 0) / (accountMessagePieTotal || 1)) *
                              100
                            ).toFixed(1)}%)`,
                            name,
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">{t("noMessagesMatchFilter")}</div>
                  )}
                </div>
              </div>
              <div className="min-w-0 space-y-2 self-center">
                {accountMessagePie.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex min-w-0 items-center gap-2 text-[#65748D] dark:text-slate-400">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
                      <span className="min-w-0 truncate">{entry.name}</span>
                    </span>
                    <strong className="shrink-0 text-[#34465F] dark:text-slate-200">
                      {numberFormat.format(entry.value)} (
                      {((entry.value / (accountMessagePieTotal || 1)) * 100).toFixed(1)}%)
                    </strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="mt-5 overflow-hidden rounded-2xl border border-[#E4EAF4] bg-white dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("topConversationsTitle")}</h2>
                  <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("topConversationsDescription")}</p>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg bg-[#F5F7FB] p-1 text-[12px] font-semibold dark:bg-slate-800">
                  {(
                    [
                      { value: "all", label: t("filterAll") },
                      { value: "USER", label: t("filterIndividual") },
                      { value: "GROUP", label: t("filterGroup") },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setThreadTypeFilter(option.value)}
                      className={`rounded-md px-3 py-1.5 transition ${
                        threadTypeFilter === option.value
                          ? "bg-white text-[#2563EB] shadow-sm dark:bg-slate-700 dark:text-blue-300"
                          : "text-[#71819A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-100"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left">
                  <thead className="bg-[#F9FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#8B98AB] dark:bg-slate-900/60 dark:text-slate-500">
                    <tr>
                      <th className="px-5 py-3">{t("colConversation")}</th>
                      <th className="px-3 py-3">{t("colType")}</th>
                      <th className="px-3 py-3">{t("colNick")}</th>
                      <th className="px-3 py-3 text-right">{t("colSentMessages")}</th>
                      <th className="px-5 py-3">{t("colLastMessage")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                    {topConversations.slice(0, 10).map((contact) => (
                      <tr key={contact.conversationId} className="text-sm hover:bg-[#FAFBFD] dark:hover:bg-white/[0.02]">
                        <td className="max-w-[220px] px-5 py-4">
                          <span className="min-w-0 truncate font-semibold text-[#263956] dark:text-slate-200">{contact.name || t("unnamed")}</span>
                        </td>
                        <td className="px-3 py-4">
                          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${contact.threadType === "GROUP" ? "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300" : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"}`}>
                            {contact.threadType === "GROUP" ? t("group") : t("individual")}
                          </span>
                        </td>
                        <td className="px-3 py-4 text-xs text-[#6E7D94] dark:text-slate-400">{accountNameById.get(contact.accountId) ?? "—"}</td>
                        <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">{numberFormat.format(contact.messageCount)}</td>
                        <td className="whitespace-nowrap px-5 py-4 text-xs text-[#6E7D94] dark:text-slate-400">{formatDateTime(contact.lastMessageAt, t)}</td>
                      </tr>
                    ))}
                    {!loading && topConversations.length === 0 && (
                      <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-[#8794A9]">{t("noConversationsMatchFilter")}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-5 overflow-hidden rounded-2xl border border-[#E4EAF4] bg-white dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-[#17243D] dark:text-white">{t("orgNicksTitle")}</h2>
                  <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">{t("orgNicksDescription")}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                  <FilterIcon className="h-3 w-3" /> {t("nickCount", { count: accounts.length })}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left">
                  <thead className="bg-[#F9FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#8B98AB] dark:bg-slate-900/60 dark:text-slate-500">
                    <tr>
                      <th className="px-5 py-3">{t("colNickHeader")}</th>
                      <th className="px-3 py-3">{t("colOwner")}</th>
                      <th className="px-3 py-3">{t("colStatus")}</th>
                      <th className="px-3 py-3 text-right">{t("colIndividual")}</th>
                      <th className="px-3 py-3 text-right">{t("colGroup")}</th>
                      <th className="px-3 py-3 text-right">{t("colSentMessages")}</th>
                      <th className="px-3 py-3">{t("colMessageShare")}</th>
                      <th className="px-5 py-3">{t("colLastSync")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                    {accounts.map((account) => {
                      const share = messageShareByAccountId.get(account.accountId) ?? 0;
                      return (
                        <tr key={account.accountId} className="text-sm hover:bg-[#FAFBFD] dark:hover:bg-white/[0.02]">
                          <td className="max-w-[220px] px-5 py-4">
                            <div className="flex items-center gap-3">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                                <MessageIcon className="h-4 w-4" />
                              </span>
                              <span className="min-w-0 truncate font-semibold text-[#263956] dark:text-slate-200">{account.name || t("unnamed")}</span>
                            </div>
                          </td>
                          <td className="px-3 py-4 text-xs text-[#6E7D94] dark:text-slate-400">{account.owner?.username ?? "—"}</td>
                          <td className="px-3 py-4">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${account.status === "CONNECTED" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"}`}>
                              {STATUS_LABEL_KEYS[account.status] ? t(STATUS_LABEL_KEYS[account.status]) : account.status}
                            </span>
                          </td>
                          <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">{numberFormat.format(account.individualCount)}</td>
                          <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">{numberFormat.format(account.groupCount)}</td>
                          <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">{numberFormat.format(account.messageCount)}</td>
                          <td className="px-3 py-4">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[#EEF2F8] dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-[#2563EB]"
                                  style={{ width: `${Math.min(100, share)}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-xs font-semibold text-[#34465F] dark:text-slate-300">
                                {share.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-xs text-[#6E7D94] dark:text-slate-400">{formatDateTime(account.lastSyncedAt, t)}</td>
                        </tr>
                      );
                    })}
                    {!loading && accounts.length === 0 && (
                      <tr><td colSpan={8} className="px-5 py-12 text-center text-sm text-[#8794A9]">{t("noOrgAccountsMatchFilter")}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </DashboardShell>
  );
}
