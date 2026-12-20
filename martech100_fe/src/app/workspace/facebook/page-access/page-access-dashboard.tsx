"use client";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec, choiceFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import { LuRefreshCw, LuSearch, LuShieldCheck, LuX } from "react-icons/lu";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api-client";
import {
  approvePageAccessRequest,
  listPageAccessRequests,
  rejectPageAccessRequest,
  type PageAccessRequestItem,
  type PageAccessStatus,
  type PagePermissions,
} from "@/services/pageAccessService";

const DEFAULT_PERMISSIONS: PagePermissions = {
  canView: true,
  canCreatePost: false,
  canReplyComment: false,
  canReplyMessage: false,
  canViewAnalytics: false,
};

const PERMISSION_KEYS: (keyof PagePermissions)[] = [
  "canView",
  "canCreatePost",
  "canReplyComment",
  "canReplyMessage",
  "canViewAnalytics",
];

const FILTERS: { value: "" | PageAccessStatus; labelKey: string }[] = [
  { value: "PENDING", labelKey: "filterPending" },
  { value: "APPROVED", labelKey: "filterApproved" },
  { value: "REJECTED", labelKey: "filterRejected" },
  { value: "", labelKey: "filterAll" },
];

function statusBadge(
  status: PageAccessStatus,
  t: ReturnType<typeof useTranslations>,
) {
  const styles: Record<PageAccessStatus, string> = {
    PENDING:
      "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
    APPROVED:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    REJECTED:
      "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
  };
  const labelKey: Record<PageAccessStatus, string> = {
    PENDING: "statusPending",
    APPROVED: "statusApproved",
    REJECTED: "statusRejected",
  };
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles[status]}`}
    >
      {t(labelKey[status])}
    </span>
  );
}

const PAGE_ACCESS_STATUS_CODEC = choiceFilterCodec<"" | PageAccessStatus>(["", "PENDING", "APPROVED", "REJECTED"]);

export function PageAccessDashboard() {
  const t = useTranslations("pageAccess.admin");
  const { user } = useAuth();
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [statusFilter, setStatusFilter] = useUrlFilterState<"" | PageAccessStatus>("status", "PENDING", PAGE_ACCESS_STATUS_CODEC);
  const [items, setItems] = useState<PageAccessRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PagePermissions>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listPageAccessRequests(
        statusFilter || undefined,
      );
      setItems(result.items);
      setDrafts((previous) => {
        const next = { ...previous };
        for (const item of result.items) {
          if (item.status === "PENDING" && !next[item.requestId]) {
            next[item.requestId] = { ...DEFAULT_PERMISSIONS };
          }
        }
        return next;
      });
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : t("loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, t]);

  useEffect(() => {
    if (user?.role !== "admin") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- requests are loaded from the BFF after mount
    void load();
  }, [user?.role, load]);

  function togglePermission(requestId: string, key: keyof PagePermissions) {
    setDrafts((previous) => ({
      ...previous,
      [requestId]: {
        ...(previous[requestId] ?? DEFAULT_PERMISSIONS),
        [key]: !(previous[requestId] ?? DEFAULT_PERMISSIONS)[key],
      },
    }));
  }

  async function approve(item: PageAccessRequestItem) {
    setBusyId(item.requestId);
    setError(null);
    try {
      await approvePageAccessRequest(
        item.requestId,
        drafts[item.requestId] ?? DEFAULT_PERMISSIONS,
      );
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : t("approveError"),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function reject(item: PageAccessRequestItem) {
    const confirmed = window.confirm(
      t("confirmReject", {
        username: item.user?.username ?? item.user?.email ?? "?",
        pageName: item.page.name,
      }),
    );
    if (!confirmed) return;
    setBusyId(item.requestId);
    setError(null);
    try {
      await rejectPageAccessRequest(item.requestId);
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : t("rejectError"),
      );
    } finally {
      setBusyId(null);
    }
  }

  const visible = items.filter((item) => {
    const haystack =
      `${item.user?.username ?? ""} ${item.user?.email ?? ""} ${item.page.name}`.toLocaleLowerCase(
        "vi",
      );
    return haystack.includes(search.trim().toLocaleLowerCase("vi"));
  });

  return (
    <div className="space-y-5">
      {user?.role !== "admin" ? (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
          <LuShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p>{t("noAccess")}</p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-app-border bg-app-raised shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-app-border px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-app-ink">
                {t("pageTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-app-ink-muted">
                {t("pageSubtitle")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label={t("loading")}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-canvas text-app-ink-muted transition hover:border-blue-500/40 hover:text-app-ink disabled:cursor-wait disabled:opacity-50"
            >
              <LuRefreshCw
                className={`size-4 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="flex flex-col gap-3 border-b border-app-border bg-app-muted/30 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value || "ALL"}
                  type="button"
                  onClick={() => setStatusFilter(filter.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === filter.value
                      ? "bg-[#1877F2] text-white shadow-xs"
                      : "border border-app-border bg-app-raised text-app-ink-muted hover:text-app-ink"
                  }`}
                >
                  {t(filter.labelKey)}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <LuSearch
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-app-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t("searchPlaceholder")}
                placeholder={t("searchPlaceholder")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-9 w-full rounded-xl border border-app-border bg-app-canvas pl-9 pr-8 text-xs text-app-ink placeholder:text-app-ink-muted focus:border-[#1877F2] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink"
                >
                  <LuX className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="m-5 rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-sm text-rose-700 dark:text-rose-300 sm:mx-6">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex min-h-40 items-center justify-center gap-2 px-5 py-10 text-sm text-app-ink-muted">
              <LuRefreshCw className="size-4 animate-spin" aria-hidden="true" />
              <span>{t("loading")}</span>
            </div>
          ) : visible.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-app-border bg-app-muted/40 text-[11px] font-semibold uppercase tracking-wide text-app-ink-muted">
                  <tr>
                    <th className="px-5 py-3 sm:px-6">{t("tableRequester")}</th>
                    <th className="px-4 py-3">{t("tablePage")}</th>
                    <th className="px-4 py-3">{t("tableRequestedAt")}</th>
                    <th className="px-4 py-3">{t("tableStatus")}</th>
                    <th className="px-5 py-3 text-right sm:px-6">
                      {t("tableActions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {visible.map((item) => {
                    const draft = drafts[item.requestId] ?? DEFAULT_PERMISSIONS;
                    const busy = busyId === item.requestId;
                    return (
                      <tr key={item.requestId} className="transition hover:bg-app-muted/25">
                        <td className="px-5 py-4 sm:px-6">
                          <p className="font-semibold text-app-ink">
                            {item.user?.username ?? "—"}
                          </p>
                          <p className="text-xs text-app-ink-muted">
                            {item.user?.email}
                          </p>
                        </td>
                        <td className="px-4 py-4 font-medium text-app-ink">
                          {item.page.name}
                        </td>
                        <td className="px-4 py-4 text-xs text-app-ink-muted">
                          {new Intl.DateTimeFormat("vi-VN").format(
                            new Date(item.requestedAt),
                          )}
                        </td>
                        <td className="px-4 py-4">
                          {statusBadge(item.status, t)}
                        </td>
                        <td className="px-5 py-4 sm:px-6">
                          <div className="flex flex-col items-end gap-2.5">
                            {item.status === "PENDING" && (
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {PERMISSION_KEYS.map((key) => (
                                  <label
                                    key={key}
                                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-app-border bg-app-canvas px-2 py-1 text-xs text-app-ink-muted transition hover:text-app-ink"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={draft[key]}
                                      onChange={() =>
                                        togglePermission(item.requestId, key)
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#1877F2]"
                                    />
                                    {t(
                                      `perm${key.charAt(0).toUpperCase()}${key.slice(1)}`,
                                    )}
                                  </label>
                                ))}
                              </div>
                            )}
                            {item.status === "PENDING" && (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void approve(item)}
                                  className="rounded-lg bg-[#1877F2] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1366D6] disabled:opacity-50"
                                >
                                  {t("approveAction")}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void reject(item)}
                                  className="rounded-lg border border-rose-500/25 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300"
                                >
                                  {t("rejectAction")}
                                </button>
                              </div>
                            )}
                            {item.status !== "PENDING" && item.reviewer && (
                              <span className="text-xs text-app-ink-muted">
                                {item.reviewer.username}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <span className="grid size-12 place-items-center rounded-2xl border border-[#1877F2]/20 bg-[#1877F2]/10 text-[#1877F2]">
                <LuShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-app-ink-muted">
                {t("empty")}
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
