"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  AlertIcon,
  CheckIcon,
  ChevronRightIcon,
  LinkIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";
import type { FacebookPage } from "@/app/workspace/facebook/types";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/lib/api-client";
import {
  getAvailablePages,
  requestPageAccess,
  type AvailablePage,
} from "@/services/pageAccessService";

type ConnectionState = "loading" | "connected" | "disconnected" | "error";

type ApiErrorBody = {
  error?: string;
  message?: string;
};

class FacebookApiError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "backend" | "network",
  ) {
    super(message);
  }
}

function oauthErrorMessage(error: string, t: ReturnType<typeof useTranslations>) {
  const knownErrors: Record<string, string> = {
    access_denied: t("oauthErrors.accessDenied"),
    state_mismatch: t("oauthErrors.stateMismatch"),
    token_exchange_failed: t("oauthErrors.tokenExchangeFailed"),
  };
  if (knownErrors[error]) return knownErrors[error];

  const safeCode = error.replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 80);
  return safeCode
    ? t("oauthErrors.withCode", { code: safeCode })
    : t("oauthErrors.generic");
}

async function readApi<T>(
  url: string,
  init: RequestInit | undefined,
  t: ReturnType<typeof useTranslations>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      credentials: "include",
    });
  } catch {
    throw new FacebookApiError(
      t("networkError"),
      "network",
    );
  }

  let body: (T & ApiErrorBody) | null = null;
  try {
    body = (await response.json()) as T & ApiErrorBody;
  } catch {
    // A missing/expired UI session can be redirected to the login HTML by proxy.
  }

  if (response.status === 401 || response.redirected) {
    throw new FacebookApiError(
      t("sessionExpired"),
      "auth",
    );
  }

  if (!response.ok) {
    throw new FacebookApiError(
      body?.message ?? t("backendUnavailable"),
      body?.error === "BACKEND_UNAVAILABLE" ? "network" : "backend",
    );
  }

  if (!body) {
    throw new FacebookApiError(
      t("invalidResponse"),
      "backend",
    );
  }

  return body;
}

function LoadingSpinner() {
  return (
    <span
      aria-hidden="true"
      className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}

function FacebookMark() {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#1877F2] text-3xl font-bold text-white shadow-[0_10px_24px_rgba(24,119,242,0.25)]">
      f
    </span>
  );
}

function PageAvatar({ page }: { page: FacebookPage }) {
  if (page.pictureUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- URL is supplied dynamically by the backend
      <img
        src={page.pictureUrl}
        alt=""
        className="h-11 w-11 shrink-0 rounded-xl border border-[#E4EAF3] object-cover dark:border-slate-700"
        referrerPolicy="no-referrer"
      />
    );
  }

  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-sm font-bold text-[#1877F2] dark:bg-blue-500/10 dark:text-blue-300">
      {page.name.charAt(0).toUpperCase()}
    </span>
  );
}

export function FacebookSettingsClient({
  callbackConnected,
  callbackError,
}: {
  callbackConnected: boolean;
  callbackError?: string;
}) {
  const t = useTranslations("settings.facebookSettings");
  const tAccess = useTranslations("pageAccess.user");
  const { logout } = useAuth();
  const [searchValue, setSearchValue] = useState("");
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("loading");
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<FacebookApiError["kind"] | null>(
    null,
  );
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [availablePages, setAvailablePages] = useState<AvailablePage[]>([]);
  const [availablePagesLoading, setAvailablePagesLoading] = useState(false);
  const [availablePagesError, setAvailablePagesError] = useState<string | null>(null);
  const [requestingPageId, setRequestingPageId] = useState<string | null>(null);
  const [requestingSelected, setRequestingSelected] = useState(false);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  // A teammate's own `FacebookConnection` already carries the whole
  // workspace's Pages (see CrmAccessService.scope() / PagePermissionService
  // on the backend) — without this, the badge kept saying "Chưa kết nối"
  // for every other member of the org even after someone had connected.
  const { user } = useAuth();
  const [connectedByTeammate, setConnectedByTeammate] = useState<
    string | null
  >(null);

  const loadConnection = useCallback(async () => {
    setConnectionState("loading");
    setError(null);
    setErrorKind(null);
    setPagesError(null);

    try {
      const status = await readApi<{ connected: boolean }>(
        "/api/facebook/status",
        undefined,
        t,
      );
      let connected = status.connected;

      try {
        const workspace = await readApi<{
          connections: { userId: string; username: string; email: string }[];
        }>("/api/facebook/connections", undefined, t);
        const teammate = workspace.connections.find(
          (connection) => connection.userId !== user?.id,
        );
        setConnectedByTeammate(
          !connected && teammate
            ? teammate.username || teammate.email
            : null,
        );
      } catch {
        // Non-essential: the user's own status above already decides
        // whether this account can reach its Pages.
        setConnectedByTeammate(null);
      }

      if (connected || callbackConnected) {
        try {
          const pageResult = await readApi<{ pages: FacebookPage[] }>(
            "/api/facebook/pages",
            undefined,
            t,
          );
          setPages(pageResult.pages);
          connected = true;
        } catch (caughtError) {
          setPages([]);
          if (caughtError instanceof FacebookApiError && caughtError.kind === "auth") {
            throw caughtError;
          }
          setPagesError(
            caughtError instanceof Error
              ? caughtError.message
              : t("pagesLoadError"),
          );
        }
      } else {
        setPages([]);
      }

      setConnectionState(connected ? "connected" : "disconnected");
    } catch (caughtError) {
      const apiError =
        caughtError instanceof FacebookApiError
          ? caughtError
          : new FacebookApiError(t("unexpectedError"), "backend");
      setConnectionState("error");
      setError(apiError.message);
      setErrorKind(apiError.kind);
      setPages([]);
    }
  }, [callbackConnected, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- status is loaded from the BFF after mount
    void loadConnection();
  }, [loadConnection]);

  const connectFacebook = async () => {
    setConnecting(true);
    setError(null);
    setErrorKind(null);

    try {
      const result = await readApi<{ authorizationUrl: string }>(
        "/api/facebook/oauth/start",
        { method: "POST" },
        t,
      );
      const authorizationUrl = new URL(result.authorizationUrl);
      if (!['http:', 'https:'].includes(authorizationUrl.protocol)) {
        throw new FacebookApiError(
          t("invalidAuthUrl"),
          "backend",
        );
      }
      window.location.assign(authorizationUrl.toString());
    } catch (caughtError) {
      const apiError =
        caughtError instanceof FacebookApiError
          ? caughtError
          : new FacebookApiError(
              t("connectStartError"),
              "backend",
            );
      setError(apiError.message);
      setErrorKind(apiError.kind);
      setConnecting(false);
    }
  };

  const loadAvailablePages = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) setAvailablePagesLoading(true);
      setAvailablePagesError(null);
      try {
        const pages = await getAvailablePages();
        setAvailablePages(pages);
        setSelectedPageIds((previous) => {
          const stillEligible = new Set(
            pages
              .filter(
                (page) =>
                  page.permissionStatus !== "APPROVED" &&
                  page.accessRequestStatus !== "PENDING",
              )
              .map((page) => page.internalPageId),
          );
          return new Set(
            [...previous].filter((id) => stillEligible.has(id)),
          );
        });
      } catch (caught) {
        setAvailablePagesError(
          caught instanceof ApiError ? caught.message : tAccess("loadError"),
        );
      } finally {
        if (!options?.silent) setAvailablePagesLoading(false);
      }
    },
    [tAccess],
  );

  useEffect(() => {
    if (connectionState === "connected") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- page-access list is loaded from the BFF after connection status resolves
      void loadAvailablePages();
    }
  }, [connectionState, loadAvailablePages]);

  async function requestAccess(page: AvailablePage) {
    setRequestingPageId(page.internalPageId);
    setAvailablePagesError(null);
    try {
      await requestPageAccess([page.internalPageId]);
      await loadAvailablePages({ silent: true });
    } catch (caught) {
      setAvailablePagesError(
        caught instanceof ApiError ? caught.message : tAccess("requestError"),
      );
    } finally {
      setRequestingPageId(null);
    }
  }

  const eligiblePageIds = availablePages
    .filter(
      (page) =>
        page.permissionStatus !== "APPROVED" &&
        page.accessRequestStatus !== "PENDING",
    )
    .map((page) => page.internalPageId);
  const allSelected =
    eligiblePageIds.length > 0 &&
    eligiblePageIds.every((id) => selectedPageIds.has(id));

  function toggleSelectAll() {
    setSelectedPageIds(allSelected ? new Set() : new Set(eligiblePageIds));
  }

  function toggleSelectPage(pageId: string) {
    setSelectedPageIds((previous) => {
      const next = new Set(previous);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  }

  async function requestSelectedAccess() {
    if (selectedPageIds.size === 0) return;
    setRequestingSelected(true);
    setAvailablePagesError(null);
    try {
      await requestPageAccess([...selectedPageIds]);
      setSelectedPageIds(new Set());
      await loadAvailablePages({ silent: true });
    } catch (caught) {
      setAvailablePagesError(
        caught instanceof ApiError ? caught.message : tAccess("requestError"),
      );
    } finally {
      setRequestingSelected(false);
    }
  }

  const isConnected = connectionState === "connected";

  return (
    <DashboardShell
      platform="facebook"
      activeItem="settings"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1120px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
        <header className="dashboard-reveal mb-6">
          <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
            <Link href="/platforms" className="transition hover:text-[#2563EB]">
              Martech100
            </Link>
            <ChevronRightIcon className="h-3.5 w-3.5" />
            <span>{t("breadcrumbSettings")}</span>
            <ChevronRightIcon className="h-3.5 w-3.5" />
            <span aria-current="page" className="text-[#465A78] dark:text-slate-300">
              Facebook
            </span>
          </nav>
          <h1 className="text-[26px] font-bold tracking-[-0.035em] text-[#13213A] dark:text-white sm:text-[30px]">
            {t("title")}
          </h1>
          <p className="mt-1.5 max-w-2xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
            {t("subtitle")}
          </p>
        </header>

        {callbackConnected && !callbackError && (
          <div role="status" className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/20 dark:text-emerald-300">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
            {t("connectedBanner")}
          </div>
        )}

        {callbackError && (
          <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            {oauthErrorMessage(callbackError, t)}
          </div>
        )}

        <section className="rounded-2xl border border-[#E4EAF3] bg-white p-5 shadow-[0_6px_24px_rgba(28,56,104,0.06)] dark:border-slate-800 dark:bg-[#111827] sm:p-6" aria-labelledby="facebook-connection-title">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <FacebookMark />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 id="facebook-connection-title" className="text-lg font-bold text-[#17243D] dark:text-slate-100">
                  {t("accountTitle")}
                </h2>
                {connectionState === "loading" && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <LoadingSpinner /> {t("checkingBadge")}
                  </span>
                )}
                {isConnected && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <CheckIcon className="h-3.5 w-3.5" /> {t("connectedBadge")}
                  </span>
                )}
                {connectionState === "disconnected" && connectedByTeammate && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <CheckIcon className="h-3.5 w-3.5" />
                    {t("connectedByTeammateBadge", { name: connectedByTeammate })}
                  </span>
                )}
                {connectionState === "disconnected" && !connectedByTeammate && (
                  <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {t("disconnectedBadge")}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-sm leading-5 text-[#64748B] dark:text-slate-400">
                {t("authNote")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void connectFacebook()}
              disabled={connecting || connectionState === "loading"}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1877F2] px-5 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(24,119,242,0.22)] transition hover:bg-[#1165D6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-65"
            >
              {connecting ? <LoadingSpinner /> : <LinkIcon className="h-[17px] w-[17px]" />}
              {connecting
                ? t("redirecting")
                : isConnected
                  ? t("reconnect")
                  : t("connect")}
            </button>
          </div>

          {error && (
            <div role="alert" className="mt-5 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-start gap-2.5">
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </span>
              {errorKind === "auth" ? (
                <button type="button" onClick={() => void logout()} className="shrink-0 rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-950/40">
                  {t("loginAgain")}
                </button>
              ) : (
                <button type="button" onClick={() => void loadConnection()} className="shrink-0 rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold hover:bg-rose-100 dark:border-rose-800 dark:hover:bg-rose-950/40">
                  {t("retry")}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="mt-5 overflow-hidden rounded-2xl border border-[#E4EAF3] bg-white shadow-[0_6px_24px_rgba(28,56,104,0.06)] dark:border-slate-800 dark:bg-[#111827]" aria-labelledby="facebook-pages-title">
          <div className="flex items-center justify-between gap-4 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800 sm:px-6">
            <div>
              <h2 id="facebook-pages-title" className="font-bold text-[#17243D] dark:text-slate-100">
                {t("pagesTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-[#71819A] dark:text-slate-400">
                {isConnected ? t("pagesSynced", { count: pages.length }) : t("pagesConnectPrompt")}
              </p>
            </div>
            <button type="button" onClick={() => void loadConnection()} disabled={connectionState === "loading"} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4F0] text-[#52627A] transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" aria-label={t("reloadAriaLabel")}>
              <RefreshIcon className={`h-4 w-4 ${connectionState === "loading" ? "animate-spin" : ""}`} />
            </button>
          </div>

          {pagesError ? (
            <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-300 sm:m-6">
              {pagesError}
            </div>
          ) : connectionState === "loading" ? (
            <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-[#71819A] dark:text-slate-400">
              <LoadingSpinner /> {t("loadingPages")}
            </div>
          ) : isConnected && pages.length > 0 ? (
            <ul className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
              {pages.map((page) => (
                <li key={page.id} className="flex items-center gap-3 px-5 py-4 sm:px-6">
                  <PageAvatar page={page} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#17243D] dark:text-slate-100">{page.name}</p>
                    <p className="mt-0.5 truncate text-xs text-[#8290A8] dark:text-slate-400">ID: {page.id}</p>
                  </div>
                  {page.category && <span className="hidden max-w-48 truncate text-xs text-[#64748B] dark:text-slate-400 sm:block">{page.category}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex min-h-36 flex-col items-center justify-center px-5 py-8 text-center">
              <p className="text-sm font-semibold text-[#354B6B] dark:text-slate-200">
                {isConnected ? t("noPagesTitle") : t("notConnectedTitle")}
              </p>
              <p className="mt-1 text-xs text-[#8290A8] dark:text-slate-400">
                {isConnected ? t("noPagesDescription") : t("notConnectedDescription")}
              </p>
            </div>
          )}
        </section>

        {isConnected && (
          <section className="mt-5 overflow-hidden rounded-2xl border border-[#E4EAF3] bg-white shadow-[0_6px_24px_rgba(28,56,104,0.06)] dark:border-slate-800 dark:bg-[#111827]" aria-labelledby="facebook-page-access-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800 sm:px-6">
              <div>
                <h2 id="facebook-page-access-title" className="font-bold text-[#17243D] dark:text-slate-100">
                  {tAccess("sectionTitle")}
                </h2>
                <p className="mt-0.5 text-xs text-[#71819A] dark:text-slate-400">
                  {tAccess("sectionSubtitle")}
                </p>
              </div>
              {eligiblePageIds.length > 0 && (
                <div className="flex shrink-0 items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#52627A] dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    {tAccess("selectAll")}
                  </label>
                  <button
                    type="button"
                    onClick={() => void requestSelectedAccess()}
                    disabled={selectedPageIds.size === 0 || requestingSelected}
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {requestingSelected
                      ? tAccess("requesting")
                      : tAccess("requestSelectedAction", { count: selectedPageIds.size })}
                  </button>
                </div>
              )}
            </div>

            {availablePagesError ? (
              <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-300 sm:m-6">
                {availablePagesError}
              </div>
            ) : availablePagesLoading ? (
              <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-[#71819A] dark:text-slate-400">
                <LoadingSpinner /> {tAccess("loading")}
              </div>
            ) : availablePages.length > 0 ? (
              <ul className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                {availablePages.map((page) => {
                  const eligible =
                    page.permissionStatus !== "APPROVED" &&
                    page.accessRequestStatus !== "PENDING";
                  return (
                  <li key={page.internalPageId} className="flex items-center gap-3 px-5 py-4 sm:px-6">
                    {eligible && (
                      <input
                        type="checkbox"
                        checked={selectedPageIds.has(page.internalPageId)}
                        onChange={() => toggleSelectPage(page.internalPageId)}
                        className="h-4 w-4 shrink-0 rounded border-slate-300"
                        aria-label={tAccess("selectPageAriaLabel", { name: page.name })}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#17243D] dark:text-slate-100">{page.name}</p>
                      {page.category && <p className="mt-0.5 truncate text-xs text-[#8290A8] dark:text-slate-400">{page.category}</p>}
                    </div>
                    {page.permissionStatus === "APPROVED" ? (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                        {tAccess("approvedBadge")}
                      </span>
                    ) : page.accessRequestStatus === "PENDING" ? (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                        {tAccess("requestedBadge")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void requestAccess(page)}
                        disabled={requestingPageId === page.internalPageId}
                        className="inline-flex shrink-0 items-center rounded-lg border border-[#DCE4F0] px-3 py-1.5 text-xs font-semibold text-[#2563EB] transition hover:bg-blue-50 disabled:cursor-wait disabled:opacity-60 dark:border-slate-700 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        {page.accessRequestStatus === "REJECTED"
                          ? tAccess("rejectedBadge") + " · " + tAccess("requestAction")
                          : tAccess("requestAction")}
                      </button>
                    )}
                  </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex min-h-28 items-center justify-center px-5 py-8 text-center text-sm text-[#8290A8] dark:text-slate-400">
                {tAccess("empty")}
              </div>
            )}
          </section>
        )}
      </main>
    </DashboardShell>
  );
}
