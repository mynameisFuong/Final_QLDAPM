"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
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

export function PageAccessDashboard() {
  const t = useTranslations("pageAccess.admin");
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | PageAccessStatus>(
    "PENDING",
  );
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
    <DashboardShell
      platform="facebook"
      activeItem="page-access"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1300px] px-4 py-6 sm:px-6 lg:px-7">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#13213A] dark:text-white">
            {t("pageTitle")}
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
            {t("pageSubtitle")}
          </p>
        </div>

        {user?.role !== "admin" ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">
            {t("noAccess")}
          </div>
        ) : (
          <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value || "ALL"}
                  type="button"
                  onClick={() => setStatusFilter(filter.value)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === filter.value
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  {t(filter.labelKey)}
                </button>
              ))}
            </div>

            {error && (
              <div className="mb-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/20 dark:text-rose-300">
                {error}
              </div>
            )}

            {loading ? (
              <p className="py-10 text-center text-sm text-slate-500">
                {t("loading")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                    <tr>
                      <th className="px-3 py-3">{t("tableRequester")}</th>
                      <th className="px-3 py-3">{t("tablePage")}</th>
                      <th className="px-3 py-3">{t("tableRequestedAt")}</th>
                      <th className="px-3 py-3">{t("tableStatus")}</th>
                      <th className="px-3 py-3 text-right">
                        {t("tableActions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visible.map((item) => {
                      const draft = drafts[item.requestId] ?? DEFAULT_PERMISSIONS;
                      const busy = busyId === item.requestId;
                      return (
                        <tr key={item.requestId}>
                          <td className="px-3 py-4">
                            <p className="font-semibold">
                              {item.user?.username ?? "—"}
                            </p>
                            <p className="text-xs text-slate-500">
                              {item.user?.email}
                            </p>
                          </td>
                          <td className="px-3 py-4">{item.page.name}</td>
                          <td className="px-3 py-4 text-slate-500">
                            {new Intl.DateTimeFormat("vi-VN").format(
                              new Date(item.requestedAt),
                            )}
                          </td>
                          <td className="px-3 py-4">
                            {statusBadge(item.status, t)}
                          </td>
                          <td className="px-3 py-4">
                            <div className="flex flex-col items-end gap-2">
                              {item.status === "PENDING" && (
                                <div className="flex flex-wrap justify-end gap-x-3 gap-y-1">
                                  {PERMISSION_KEYS.map((key) => (
                                    <label
                                      key={key}
                                      className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={draft[key]}
                                        onChange={() =>
                                          togglePermission(item.requestId, key)
                                        }
                                        className="h-3.5 w-3.5 rounded border-slate-300"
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
                                    className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                                  >
                                    {t("approveAction")}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void reject(item)}
                                    className="rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:hover:bg-rose-500/10"
                                  >
                                    {t("rejectAction")}
                                  </button>
                                </div>
                              )}
                              {item.status !== "PENDING" && item.reviewer && (
                                <span className="text-xs text-slate-400">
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
                {!visible.length && (
                  <p className="py-10 text-center text-sm text-slate-500">
                    {t("empty")}
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </DashboardShell>
  );
}
