"use client";

import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { FacebookPageAvatar } from "../facebook-page-avatar";

import { useCallback, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import { LuFlag, LuSearch, LuShieldCheck, LuX } from "react-icons/lu";
import {
  AlertIcon,
  CheckIcon,
  LinkIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";
import type { FacebookPage } from "@/app/workspace/facebook/types";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/api-client";
import { getToken } from "@/lib/auth-token-store";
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

const FACEBOOK_PENDING = "martech.facebook.authStarted";

function oauthErrorMessage(error: string, t: ReturnType<typeof useTranslations>) {
  const knownErrors: Record<string, string> = {
    facebook_interrupted: t("oauthErrors.interrupted"),
    facebook_permission_denied: t("oauthErrors.accessDenied"),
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
  const token = getToken();
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      credentials: "include",
      headers: {
        ...init?.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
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
    <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1877F2] to-[#0D5BD9] text-[28px] font-bold text-white shadow-[0_10px_24px_rgba(24,119,242,0.26)]">
      f
    </span>
  );
}

function PageAvatar({ page }: { page: FacebookPage }) {
  return (
    <FacebookPageAvatar
      pageId={page.id}
      name={page.name}
      pictureUrl={page.pictureUrl}
      className="h-11 w-11 text-sm"
      roundedClass="rounded-xl"
    />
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
  const [searchValue, setSearchValue] = useUrlFilterState("q", "", textFilterCodec);
  const [bannerConnected, setBannerConnected] = useState(callbackConnected);
  const [bannerError, setBannerError] = useState(callbackError);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("loading");
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<FacebookApiError["kind"] | null>(
    null,
  );
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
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

  const loadConnection = useCallback(async (discover = false) => {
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
      const connected = status.connected;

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

      if (connected) {
        try {
          if (discover && status.connected) {
            await apiFetch("facebook/pages/discover", { method: "POST" });
          }
          const pageResult = await readApi<{ pages: FacebookPage[] }>(
            "/api/facebook/pages",
            undefined,
            t,
          );
          setPages(pageResult.pages);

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
  }, [t, user?.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- status is loaded from the BFF after mount
    void loadConnection();
  }, [loadConnection]);

  async function disconnectFacebook() {
    if (disconnecting || connectionState !== "connected") return;
    setDisconnecting(true);
    setError(null);
    setBannerError(undefined);
    setBannerConnected(false);
    try {
      await apiFetch("facebook/connection", { method: "DELETE" });
      setPages([]);
      setAvailablePages([]);
      setSelectedPageIds(new Set());
      setAvailablePagesError(null);
      setDisconnected(true);
      await loadConnection();
    } catch (caught) {
      setErrorKind(caught instanceof ApiError && caught.status === 401 ? "auth" : "backend");
      setError(t("disconnectError"));
    } finally {
      setDisconnecting(false);
      setConfirmDisconnect(false);
    }
  }

  const connectFacebook = async () => {
    setDisconnected(false);
    setConnecting(true);
    setBannerError(undefined);
    setBannerConnected(false);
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
      // Only a timestamp, never the OAuth URL, code or state.
      try {
        sessionStorage.setItem(FACEBOOK_PENDING, String(Date.now()));
      } catch {
        // Storage may be disabled. The provider callback still works.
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
    if (connectionState === "connected" || Boolean(connectedByTeammate)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- page-access list is loaded from the BFF after connection status resolves
      void loadAvailablePages();
    }
  }, [connectionState, connectedByTeammate, loadAvailablePages]);

  useEffect(() => {
    // Meta Business Login may offer no Cancel action on a repeat login.
    // Browser Back can restore the page from cache without a callback.
    const checkReturn = (restored: boolean) => {
      let started: number;
      try {
        started = Number(sessionStorage.getItem(FACEBOOK_PENDING));
        if (!started) return;
        sessionStorage.removeItem(FACEBOOK_PENDING);
      } catch {
        return;
      }
      if (callbackConnected || callbackError) return;
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!restored && nav?.type !== "back_forward") return;
      setConnecting(false);
      const age = Date.now() - started;
      if (age >= 0 && age < 15 * 60_000) {
        setBannerConnected(false);
        setBannerError("facebook_interrupted");
      }
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) checkReturn(true);
    };
    window.addEventListener("pageshow", onShow);
    checkReturn(false);
    return () => window.removeEventListener("pageshow", onShow);
  }, [callbackConnected, callbackError]);

  useEffect(() => {
    if (!callbackConnected && !callbackError) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preserve callback notice before stripping URL query params
    if (callbackConnected) setBannerConnected(true);
    if (callbackError) setBannerError(callbackError);
    const url = new URL(window.location.href);
    url.searchParams.delete("connected");
    url.searchParams.delete("error");
    window.history.replaceState(
      {},
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [callbackConnected, callbackError]);

  const normalizedQuery = searchValue.trim().toLocaleLowerCase("vi");
  const filteredPages = normalizedQuery
    ? pages.filter((page) =>
        `${page.name} ${page.id} ${page.category ?? ""}`
          .toLocaleLowerCase("vi")
          .includes(normalizedQuery),
      )
    : pages;
  const filteredAvailablePages = normalizedQuery
    ? availablePages.filter((page) =>
        `${page.name} ${page.facebookPageId} ${page.internalPageId} ${page.category ?? ""}`
          .toLocaleLowerCase("vi")
          .includes(normalizedQuery),
      )
    : availablePages;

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

  const eligiblePageIds = filteredAvailablePages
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
  const showToolbarSearch =
    isConnected ||
    Boolean(connectedByTeammate) ||
    pages.length > 0 ||
    availablePages.length > 0 ||
    searchValue.length > 0;

  return (
    <div className="space-y-5">
      <ConfirmDialog
        open={confirmDisconnect}
        title={t("disconnectTitle")}
        description={t("disconnectDescription")}
        confirmLabel={t("disconnectConfirm")}
        destructive
        busy={disconnecting}
        onConfirm={() => void disconnectFacebook()}
        onCancel={() => setConfirmDisconnect(false)}
      />
      {disconnected && connectionState === "disconnected" && (
        <p role="status" className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          {t("disconnectSuccess")}
        </p>
      )}
      {bannerConnected && !bannerError && isConnected && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
        >
          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("connectedBanner")}</span>
        </div>
      )}

      {bannerError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-300"
        >
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{oauthErrorMessage(bannerError, t)}</span>
        </div>
      )}

      <section
        className="relative overflow-hidden rounded-2xl border border-app-border bg-app-raised shadow-xs"
        aria-labelledby="facebook-connection-title"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-r from-[#1877F2]/[0.08] via-sky-500/[0.03] to-transparent dark:from-[#1877F2]/[0.14]"
        />
        <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-start gap-4">
            <FacebookMark />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="facebook-connection-title"
                  className="text-base font-semibold tracking-tight text-app-ink sm:text-lg"
                >
                  {t("accountTitle")}
                </h2>
                {connectionState === "loading" && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-muted/80 px-2.5 py-0.5 text-[11px] font-semibold text-app-ink-muted">
                    <LoadingSpinner /> {t("checkingBadge")}
                  </span>
                )}
                {isConnected && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    {t("connectedBadge")}
                  </span>
                )}
                {connectionState === "disconnected" && connectedByTeammate && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    {t("connectedByTeammateBadge", { name: connectedByTeammate })}
                  </span>
                )}
                {connectionState === "disconnected" && !connectedByTeammate && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-muted/80 px-2.5 py-0.5 text-[11px] font-semibold text-app-ink-muted">
                    <span className="size-1.5 rounded-full bg-slate-400 dark:bg-slate-500" aria-hidden="true" />
                    {t("disconnectedBadge")}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm leading-5 text-app-ink-muted">
                {t("subtitle")}
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-app-ink-muted">
                <LuShieldCheck
                  className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>{t("authNote")}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-start gap-2.5 sm:justify-end">
            {isConnected && (
              <button
                type="button"
                disabled={connecting || disconnecting || availablePagesLoading || requestingSelected || !!requestingPageId}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-rose-500/30 px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300"
                onClick={() => setConfirmDisconnect(true)}
              >
                {t("disconnect")}
              </button>
            )}
            <button
              type="button"
              onClick={() => void connectFacebook()}
              disabled={connecting || disconnecting || connectionState === "loading"}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-app-primary px-5 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(29,78,216,0.24)] transition hover:bg-app-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-wait disabled:opacity-65"
            >
              {connecting ? (
                <LoadingSpinner />
              ) : (
                <LinkIcon className="h-[17px] w-[17px]" />
              )}
              {connecting
                ? t("redirecting")
                : isConnected
                  ? t("reconnect")
                  : t("connect")}
            </button>
          </div>
        </div>

        {error && (
          <div className="relative px-5 pb-5 sm:px-6 sm:pb-6">
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 p-4 text-sm text-rose-800 dark:text-rose-300 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-start gap-2.5">
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </span>
              {errorKind === "auth" ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="shrink-0 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-semibold transition hover:bg-rose-500/15"
                >
                  {t("loginAgain")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadConnection()}
                  className="shrink-0 rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-semibold transition hover:bg-rose-500/15"
                >
                  {t("retry")}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section
        className="overflow-hidden rounded-2xl border border-app-border bg-app-raised shadow-xs"
        aria-labelledby="facebook-pages-title"
      >
        <div className="flex flex-col gap-3 border-b border-app-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <h2
                id="facebook-pages-title"
                className="text-base font-semibold tracking-tight text-app-ink"
              >
                {t("pagesTitle")}
              </h2>
              {isConnected && (
                <span className="rounded-full bg-app-muted px-2 py-0.5 text-[11px] font-semibold text-app-ink-muted">
                  {pages.length}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-app-ink-muted">
              {isConnected
                ? t("pagesSynced", { count: pages.length })
                : t("pagesConnectPrompt")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {showToolbarSearch && (
              <div className="relative w-full sm:w-64">
                <LuSearch
                  className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-app-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label={t("searchPlaceholder")}
                  placeholder={t("searchPlaceholder")}
                  value={searchValue}
                  onChange={(event) => setSearchValue(event.target.value)}
                  className="h-9 w-full rounded-xl border border-app-border bg-app-canvas pl-9 pr-8 text-xs text-app-ink placeholder:text-app-ink-muted focus:border-[#1877F2] focus:outline-none"
                />
                {searchValue && (
                  <button
                    type="button"
                    onClick={() => setSearchValue("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink"
                  >
                    <LuX className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => void loadConnection(true)}
              title={t("reloadAriaLabel")}
              disabled={disconnecting || connectionState === "loading"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-app-border bg-app-canvas text-app-ink-muted transition hover:border-blue-500/40 hover:text-app-ink disabled:cursor-wait disabled:opacity-50"
              aria-label={t("reloadAriaLabel")}
            >
              <RefreshIcon
                className={`h-4 w-4 ${connectionState === "loading" ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        {pagesError ? (
          <div className="m-5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300 sm:m-6">
            {pagesError}
          </div>
        ) : connectionState === "loading" ? (
          <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-app-ink-muted">
            <LoadingSpinner /> {t("loadingPages")}
          </div>
        ) : isConnected && filteredPages.length > 0 ? (
          <ul className="grid gap-3 p-5 sm:p-6 md:grid-cols-2">
            {filteredPages.map((page) => (
              <li
                key={page.id}
                className="flex items-center gap-3.5 rounded-xl border border-app-border bg-app-canvas/70 p-3.5 transition hover:border-[#1877F2]/35 hover:bg-app-canvas"
              >
                <PageAvatar page={page} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-app-ink">
                    {page.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-app-ink-muted">
                    ID: {page.id}
                  </p>
                </div>
                {page.category && (
                  <span className="hidden max-w-44 shrink-0 truncate rounded-full border border-app-border bg-app-raised px-2.5 py-0.5 text-[11px] text-app-ink-muted sm:inline-block">
                    {page.category}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : isConnected && pages.length > 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl border border-[#1877F2]/20 bg-[#1877F2]/10 text-[#1877F2]">
              <LuSearch className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-app-ink">
              {t("noPagesTitle")}
            </p>
            <button
              type="button"
              onClick={() => setSearchValue("")}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-app-border bg-app-canvas px-3.5 py-1.5 text-xs font-semibold text-app-ink transition hover:border-blue-500/40"
            >
              <LuX className="size-3.5" aria-hidden="true" />
              <span>{searchValue}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl border border-[#1877F2]/20 bg-[#1877F2]/10 text-[#1877F2]">
              <LuFlag className="size-5" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-app-ink">
              {isConnected ? t("noPagesTitle") : t("notConnectedTitle")}
            </p>
            <p className="mt-1 max-w-md text-xs text-app-ink-muted">
              {isConnected
                ? t("noPagesDescription")
                : t("notConnectedDescription")}
            </p>
          </div>
        )}
      </section>

      {(isConnected ||
        Boolean(connectedByTeammate) ||
        availablePages.length > 0) && (
        <section
          className="overflow-hidden rounded-2xl border border-app-border bg-app-raised shadow-xs"
          aria-labelledby="facebook-page-access-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-app-border px-5 py-4 sm:px-6">
            <div>
              <h2
                id="facebook-page-access-title"
                className="text-base font-semibold tracking-tight text-app-ink"
              >
                {tAccess("sectionTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-app-ink-muted">
                {tAccess("sectionSubtitle")}
              </p>
            </div>
            {eligiblePageIds.length > 0 && (
              <div className="flex shrink-0 items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-app-ink-muted hover:text-app-ink">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-slate-300 text-[#1877F2]"
                  />
                  {tAccess("selectAll")}
                </label>
                <button
                  type="button"
                  onClick={() => void requestSelectedAccess()}
                  disabled={selectedPageIds.size === 0 || requestingSelected}
                  className="inline-flex h-9 items-center justify-center rounded-xl bg-app-primary px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {requestingSelected
                    ? tAccess("requesting")
                    : tAccess("requestSelectedAction", {
                        count: selectedPageIds.size,
                      })}
                </button>
              </div>
            )}
          </div>

          {availablePagesError ? (
            <div className="m-5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300 sm:m-6">
              {availablePagesError}
            </div>
          ) : availablePagesLoading ? (
            <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-app-ink-muted">
              <LoadingSpinner /> {tAccess("loading")}
            </div>
          ) : filteredAvailablePages.length > 0 ? (
            <ul className="divide-y divide-app-border">
              {filteredAvailablePages.map((page) => {
                const eligible =
                  page.permissionStatus !== "APPROVED" &&
                  page.accessRequestStatus !== "PENDING";
                return (
                  <li
                    key={page.internalPageId}
                    className="flex items-center gap-3.5 px-5 py-3.5 transition hover:bg-app-muted/30 sm:px-6"
                  >
                    {eligible && (
                      <input
                        type="checkbox"
                        checked={selectedPageIds.has(page.internalPageId)}
                        onChange={() => toggleSelectPage(page.internalPageId)}
                        className="h-4 w-4 shrink-0 rounded border-slate-300 text-[#1877F2]"
                        aria-label={tAccess("selectPageAriaLabel", {
                          name: page.name,
                        })}
                      />
                    )}
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-app-border bg-app-muted text-xs font-bold text-[#1877F2]">
                      {page.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-app-ink">
                        {page.name}
                      </p>
                      {page.category && (
                        <p className="mt-0.5 truncate text-xs text-app-ink-muted">
                          {page.category}
                        </p>
                      )}
                    </div>
                    {page.permissionStatus === "APPROVED" ? (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                        {tAccess("approvedBadge")}
                      </span>
                    ) : page.accessRequestStatus === "PENDING" ? (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-amber-500/25 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        {tAccess("requestedBadge")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void requestAccess(page)}
                        disabled={requestingPageId === page.internalPageId}
                        className="inline-flex shrink-0 items-center rounded-xl border border-app-border bg-app-canvas px-3 py-1.5 text-xs font-semibold text-[#1877F2] transition hover:border-blue-500/40 hover:bg-[#1877F2]/10 disabled:cursor-wait disabled:opacity-60"
                      >
                        {page.accessRequestStatus === "REJECTED"
                          ? tAccess("rejectedBadge") +
                            " · " +
                            tAccess("requestAction")
                          : tAccess("requestAction")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex min-h-28 items-center justify-center px-5 py-8 text-center text-sm text-app-ink-muted">
              {tAccess("empty")}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
