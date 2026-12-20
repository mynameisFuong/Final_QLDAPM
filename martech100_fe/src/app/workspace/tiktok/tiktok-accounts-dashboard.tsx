"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useUrlFilterState,
  textFilterCodec,
  choiceFilterCodec,
} from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Building2,
  ChevronDown,
  ExternalLink,
  KeyRound,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  AlertIcon,
  CheckIcon,
  TikTokIcon,
} from "@/app/workspace/components/icons";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import { apiFetch, ApiError } from "@/lib/api-client";

import {
  TikTokPageHeader,
  VideoChannelCard,
  videoButton,
  videoPanel,
  videoUi,
} from "./workspace-ui";
import { omitDefaultCodec } from "./workspace-filters";
import { TikTokOrganizationPanel } from "./accounts/tiktok-organization-panel";
const TAB_CODEC = omitDefaultCodec(
  choiceFilterCodec(["accounts", "organization"] as const),
  "accounts",
);

const KNOWN_OAUTH_ERRORS = new Set([
  "access_denied",
  "invalid_state",
  "missing_code",
  "missing_config",
  "callback_failed",
  "token_exchange_failed",
  "user_info_failed",
  "business",
  "business_denied",
  "business_failed",
]);

type TikTokAccount = {
  openId: string;
  unionId?: string;
  displayName: string;
  avatarUrl?: string;
  connectionType: "OAUTH" | "PUBLIC_CRAWL";
  publicUsername?: string;
  publicChannelUrl?: string;
  accessExpiresAt?: string;
  refreshExpiresAt?: string;
  scopes: string[];
  followerCount?: number;
  followingCount?: number;
  likesCount?: number;
  videoCount?: number;
  connectedAt: string;
  updatedAt: string;
  lastSyncedAt?: string | null;
  lastSyncStatus?: string;
  lastSyncError?: string | null;
  admin?: { id: string; username: string; email: string } | null;
};

type AccountsResponse = {
  configured: boolean;
  publicCrawl?: { enabled: boolean; source: string; maxVideos: number };
  accounts: TikTokAccount[];
  error?: string;
};

type TikTokTokenStatus = {
  workerConfigured: boolean;
  staticFallbackConfigured: boolean;
  activeSource: "session-worker" | "manual" | "environment" | null;
  manual: {
    configured: boolean;
    usable: boolean;
    suffix: string | null;
    updatedAt: string | null;
    lastFailedAt: string | null;
  };
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

type TikTokAccountsDashboardProps = {
  initialAccounts: TikTokAccount[];
  configured: boolean;
  publicCrawl: { enabled: boolean; source: string; maxVideos: number };
  loadError?: string;
  connected: boolean;
  connectedAccount?: string;
  oauthError?: string;
  businessConnected?: boolean;
  businessOpenId?: string;
};

export function TikTokAccountsDashboard({
  initialAccounts,
  configured,
  publicCrawl,
  loadError,
  connected,
  connectedAccount,
  oauthError,
  businessConnected,
  businessOpenId,
}: TikTokAccountsDashboardProps) {
  const t = useTranslations("workspaceTiktok.accountsDashboard");
  const u = useTranslations("workspaceTiktok.unified");
  const [tab, setTab] = useUrlFilterState("tab", "accounts", TAB_CODEC);
  const [accounts, setAccounts] = useState<TikTokAccount[]>(initialAccounts);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncingOpenId, setSyncingOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => {
    if (oauthError) {
      return KNOWN_OAUTH_ERRORS.has(oauthError)
        ? t(`oauthErrors.${oauthError}`)
        : t("oauthErrors.generic", { code: oauthError });
    }
    return loadError || null;
  });
  const [notice, setNotice] = useState<string | null>(() =>
    businessConnected ? t("businessOauthSuccess") : connected
      ? t("connectedNotice", {
          account: connectedAccount || t("defaultAccountName"),
        })
      : null,
  );
  const [searchValue, setSearchValue] = useUrlFilterState(
    "q",
    "",
    textFilterCodec,
  );
  const [disconnectTarget, setDisconnectTarget] =
    useState<TikTokAccount | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [showPublicConnect, setShowPublicConnect] = useState(false);
  const [publicChannelUrl, setPublicChannelUrl] = useState("");
  const [connectingPublic, setConnectingPublic] = useState(false);
  const [filterKind, setFilterKind] = useState<"all" | "oauth" | "public">(
    "all",
  );
  const [showTokenSettings, setShowTokenSettings] = useState(false);
  const [showBusinessOauth, setShowBusinessOauth] = useState(Boolean(businessOpenId));
  const [tokenStatus, setTokenStatus] = useState<TikTokTokenStatus | null>(
    null,
  );
  const [manualToken, setManualToken] = useState("");
  const [showManualToken, setShowManualToken] = useState(false);
  const [loadingTokenStatus, setLoadingTokenStatus] = useState(false);
  const [savingManualToken, setSavingManualToken] = useState(false);
  const [removeManualTokenOpen, setRemoveManualTokenOpen] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<AccountsResponse>("tiktok/accounts");
      setAccounts(payload.accounts || []);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("loadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!showPublicConnect) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !connectingPublic) {
        setShowPublicConnect(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPublicConnect, connectingPublic]);

  useEffect(() => {
    if (connected || oauthError || businessConnected) {
      const url = new URL(window.location.href);
      for (const key of ["connected", "account", "oauth_error", "business_connected", "openId"])
        url.searchParams.delete(key);
      window.history.replaceState(
        {},
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }, [connected, oauthError, businessConnected]);

  const [startingOAuth, setStartingOAuth] = useState(false);
  const [businessAccount, setBusinessAccount] = useState(
    () => initialAccounts.some((account) => account.openId === businessOpenId) ? businessOpenId ?? "" : "",
  );
  const effectiveBusinessAccount = useMemo(() => {
    if (businessAccount && accounts.some((account) => account.openId === businessAccount)) {
      return businessAccount;
    }
    return accounts.length === 1 ? accounts[0].openId : "";
  }, [accounts, businessAccount]);
  const startOAuth = async (openId?: string) => {
    if (startingOAuth) return;
    setStartingOAuth(true);
    setError(null);
    try {
      const { authorizationUrl } = await apiFetch<{ authorizationUrl: string }>(
        openId ? "tiktok/business/oauth/start" : "tiktok/oauth/start",
        { method: "POST", ...(openId ? { body: JSON.stringify({ openId }) } : {}) },
      );
      const url = new URL(authorizationUrl);
      if (url.protocol !== "https:" ||
          (url.hostname !== "tiktok.com" && !url.hostname.endsWith(".tiktok.com"))) {
        throw new Error(t("oauthErrors.callback_failed"));
      }
      window.location.assign(url.href);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("oauthErrors.callback_failed"));
      setStartingOAuth(false);
    }
  };

  const oauthCount = useMemo(
    () => accounts.filter((account) => account.connectionType === "OAUTH").length,
    [accounts],
  );
  const publicCount = useMemo(
    () =>
      accounts.filter((account) => account.connectionType === "PUBLIC_CRAWL")
        .length,
    [accounts],
  );

  const visibleAccounts = useMemo(() => {
    const query = searchValue.trim().toLocaleLowerCase("vi");
    return accounts.filter((account) => {
      if (filterKind === "oauth" && account.connectionType !== "OAUTH") {
        return false;
      }
      if (
        filterKind === "public" &&
        account.connectionType !== "PUBLIC_CRAWL"
      ) {
        return false;
      }
      if (!query) return true;
      return (
        account.displayName.toLocaleLowerCase("vi").includes(query) ||
        (account.publicUsername?.toLocaleLowerCase("vi").includes(query) ??
          false) ||
        account.openId.toLocaleLowerCase("vi").includes(query)
      );
    });
  }, [accounts, filterKind, searchValue]);

  const formatSyncStatus = (status?: string | null) => {
    if (!status) return "—";
    if (status === "SUCCESS") return t("syncStatusSuccess");
    if (status === "FAILED") return t("syncStatusFailed");
    if (status === "SYNCING") return t("syncStatusSyncing");
    if (status === "PENDING") return t("syncStatusPending");
    return status;
  };

  const syncAccounts = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await syncAllTikTok({
        onProgress: (job) =>
          setNotice(
            t("syncProgressAccount", {
              completed: job.completed,
              total: job.total,
              account: job.currentAccount ? ` · ${job.currentAccount}` : "",
            }),
          ),
      });
      await loadAccounts();
      setNotice(
        payload.failed.length
          ? t("syncSuccessPartial", { count: payload.failed.length })
          : t("syncSuccess"),
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : t("syncError"),
      );
    } finally {
      setSyncing(false);
    }
  };

  const disconnectAccount = async () => {
    if (!disconnectTarget) return;
    setDisconnecting(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await apiFetch<{ warning?: string }>(
        `tiktok/accounts/${encodeURIComponent(disconnectTarget.openId)}`,
        { method: "DELETE" },
      );
      setAccounts((current) =>
        current.filter((account) => account.openId !== disconnectTarget.openId),
      );
      setNotice(
        payload.warning ||
          t("disconnectedNotice", { name: disconnectTarget.displayName }),
      );
      setDisconnectTarget(null);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("disconnectError"),
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const connectPublicChannel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setConnectingPublic(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await apiFetch<{ account?: { displayName?: string } }>(
        "tiktok/public-accounts",
        {
          method: "POST",
          body: JSON.stringify({ channelUrl: publicChannelUrl.trim() }),
        },
      );
      await loadAccounts();
      setNotice(
        t("publicConnectedNotice", {
          name: payload.account?.displayName || t("defaultDisconnectName"),
        }),
      );
      setPublicChannelUrl("");
      setShowPublicConnect(false);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("publicConnectError"),
      );
    } finally {
      setConnectingPublic(false);
    }
  };

  const loadTokenStatus = useCallback(async () => {
    setLoadingTokenStatus(true);
    try {
      const payload = await apiFetch<TikTokTokenStatus>("tiktok/session-token");
      setTokenStatus(payload);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("tokenLoadError"),
      );
    } finally {
      setLoadingTokenStatus(false);
    }
  }, [t]);

  const toggleTokenSettings = () => {
    setShowBusinessOauth(false);
    setShowTokenSettings((current) => {
      if (!current && !tokenStatus) void loadTokenStatus();
      return !current;
    });
  };

  const toggleBusinessOauth = () => {
    setShowTokenSettings(false);
    setShowBusinessOauth((current) => !current);
  };

  const saveManualToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingManualToken(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await apiFetch<TikTokTokenStatus>(
        "tiktok/session-token/manual",
        {
          method: "PUT",
          body: JSON.stringify({ msToken: manualToken.trim() }),
        },
      );
      setTokenStatus(payload);
      setManualToken("");
      setShowManualToken(false);
      setNotice(t("tokenSavedNotice"));
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("tokenSaveError"),
      );
    } finally {
      setSavingManualToken(false);
    }
  };

  const removeManualToken = async () => {
    setSavingManualToken(true);
    setError(null);
    try {
      const payload = await apiFetch<TikTokTokenStatus>(
        "tiktok/session-token/manual",
        {
          method: "DELETE",
        },
      );
      setTokenStatus(payload);
      setRemoveManualTokenOpen(false);
      setNotice(t("tokenRemovedNotice"));
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : t("tokenRemoveError"),
      );
    } finally {
      setSavingManualToken(false);
    }
  };

  async function syncOne(openId: string) {
    setSyncingOpenId(openId);
    setError(null);
    try {
      await apiFetch("tiktok/sync", {
        method: "POST",
        body: JSON.stringify({ openId }),
      });
      await loadAccounts();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("syncError"));
    } finally {
      setSyncingOpenId(null);
    }
  }

  return (
    <>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <input type="search" aria-label={t("searchPlaceholder")} placeholder={t("searchPlaceholder")}
          value={searchValue} onChange={(event) => setSearchValue(event.target.value)}
          className="w-full rounded-xl border border-app-border bg-app-canvas px-3 py-2 text-sm sm:max-w-sm" />
        <TikTokPageHeader
          page="accounts"
          actions={
            <>
              <button
                type="button"
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
                onClick={() => void syncAccounts()}
                disabled={syncing || loading || !accounts.length}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                {u(syncing ? "syncing" : "syncAll")}
              </button>
              <button
                type="button"
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
                disabled={!publicCrawl.enabled}
                onClick={() => {
                  setTab("accounts");
                  setShowPublicConnect((value) => !value);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {u("public")}
              </button>
              <button
                className={`h-9 ${videoUi.primaryButton} ${videoUi.focusRing} ${
                  !configured ? "pointer-events-none opacity-50" : ""
                }`}
                type="button" disabled={!configured || startingOAuth} onClick={() => void startOAuth()}
              >
                <Link2 className="h-3.5 w-3.5" />
                {t("oauthConnectButton")}
              </button>
            </>
          }
        />
        <div
          role="tablist"
          className={`flex items-center gap-1 border-b ${videoUi.divider}`}
          aria-label={u("accountList")}
        >
          <button
            id="tiktok-tab-accounts"
            type="button"
            role="tab"
            aria-selected={tab === "accounts"}
            aria-controls="tiktok-panel-accounts"
            onClick={() => setTab("accounts")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
              tab === "accounts"
                ? "border-[#2563EB] text-[#2563EB] dark:border-[#60A5FA] dark:text-[#60A5FA]"
                : `border-transparent ${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {u("accountList")} ({accounts.length})
          </button>
          <button
            id="tiktok-tab-organization"
            type="button"
            role="tab"
            aria-selected={tab === "organization"}
            aria-controls="tiktok-panel-organization"
            onClick={() => setTab("organization")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
              tab === "organization"
                ? "border-[#2563EB] text-[#2563EB] dark:border-[#60A5FA] dark:text-[#60A5FA]"
                : `border-transparent ${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            {u("organization")}
          </button>
        </div>
        {tab === "organization" ? (
          <div
            role="tabpanel"
            id="tiktok-panel-organization"
            aria-labelledby="tiktok-tab-organization"
          >
            <TikTokOrganizationPanel />
          </div>
        ) : (
          <div
            role="tabpanel"
            id="tiktok-panel-accounts"
            aria-labelledby="tiktok-tab-accounts"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className={`inline-flex rounded-xl p-0.5 ${videoUi.inset}`}
                role="group"
                aria-label={t("filterKindAria")}
              >
                {(
                  [
                    {
                      id: "all" as const,
                      label: `${t("filterAll")} (${accounts.length})`,
                    },
                    {
                      id: "oauth" as const,
                      label: `${t("filterOauth")} (${oauthCount})`,
                    },
                    {
                      id: "public" as const,
                      label: `${t("filterPublic")} (${publicCount})`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={filterKind === item.id}
                    onClick={() => setFilterKind(item.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      filterKind === item.id
                        ? "bg-white text-[#13213A] shadow-sm dark:bg-[#2563EB]/25 dark:text-white"
                        : `${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTokenSettings}
                  aria-expanded={showTokenSettings}
                  className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing} ${
                    showTokenSettings
                      ? "border-[#2563EB] bg-[#EEF4FF] text-[#2563EB] dark:border-[#60A5FA] dark:bg-[#2563EB]/15 dark:text-[#93C5FD]"
                      : ""
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {t("tokenSettingsButton")}
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showTokenSettings ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={toggleBusinessOauth}
                  aria-expanded={showBusinessOauth}
                  className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing} ${
                    showBusinessOauth
                      ? "border-[#2563EB] bg-[#EEF4FF] text-[#2563EB] dark:border-[#60A5FA] dark:bg-[#2563EB]/15 dark:text-[#93C5FD]"
                      : ""
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {t("businessOauthToggle")}
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showBusinessOauth ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>
            </div>

            {showBusinessOauth && (
              <section className={videoPanel}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className={`text-base font-bold ${videoUi.textPrimary}`}>
                      {u("businessOauthTitle")}
                    </h2>
                    <p className={`mt-1 text-xs leading-5 ${videoUi.textMuted}`}>
                      {u("businessOauthHint")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select aria-label={t("businessOauthAccount")} value={effectiveBusinessAccount}
                      onChange={(event) => setBusinessAccount(event.target.value)}
                      className="min-w-36 rounded-lg border border-app-border bg-app-canvas px-3 py-2 text-sm">
                      <option value="">{t("businessOauthAccount")}</option>
                      {accounts.map((account) => <option key={account.openId} value={account.openId}>{account.displayName}</option>)}
                    </select>
                    <button type="button" className={videoButton} disabled={!effectiveBusinessAccount || startingOAuth}
                      onClick={() => void startOAuth(effectiveBusinessAccount)}>
                      {t("businessOauthConnect")}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {showPublicConnect && (
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="tiktok-public-connect-title"
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
                onClick={() => {
                  if (!connectingPublic) setShowPublicConnect(false);
                }}
              >
                <form
                  onSubmit={connectPublicChannel}
                  onClick={(event) => event.stopPropagation()}
                  className={`${videoPanel} w-full max-w-lg`}
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <h2
                      id="tiktok-public-connect-title"
                      className={`text-base font-bold ${videoUi.textPrimary}`}
                    >
                      {t("publicConnectModalTitle")}
                    </h2>
                    <button
                      type="button"
                      disabled={connectingPublic}
                      onClick={() => setShowPublicConnect(false)}
                      aria-label={t("cancel")}
                      className={`rounded-lg p-1 ${videoUi.textMuted} hover:bg-slate-100 dark:hover:bg-white/[0.06]`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <label className={`block text-sm font-semibold ${videoUi.textSecondary}`}>
                    {t("publicUrlLabel")}
                    <input
                      type="text"
                      required
                      autoFocus
                      value={publicChannelUrl}
                      onChange={(event) =>
                        setPublicChannelUrl(event.target.value)
                      }
                      placeholder={t("publicUrlPlaceholder")}
                      className={`mt-2 h-11 w-full px-4 font-normal ${videoUi.input}`}
                    />
                  </label>
                  <p className={`mt-3 text-xs leading-5 ${videoUi.textMuted}`}>
                    {t("publicCrawlHint", {
                      source: publicCrawl.source,
                      maxVideos: publicCrawl.maxVideos,
                    })}
                  </p>
                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={connectingPublic}
                      onClick={() => setShowPublicConnect(false)}
                      className={`${videoUi.secondaryButton} h-10`}
                    >
                      {t("cancel")}
                    </button>
                    <button
                      type="submit"
                      disabled={connectingPublic || !publicChannelUrl.trim()}
                      className={`${videoUi.primaryButton} h-10`}
                    >
                      {connectingPublic ? t("connecting") : t("connectChannel")}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {showTokenSettings && (
              <section className={videoPanel}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h2 className={`text-base font-bold ${videoUi.textPrimary}`}>
                      {t("tokenPanelTitle")}
                    </h2>
                    <p className={`mt-1 text-xs leading-5 ${videoUi.textMuted}`}>
                      {t("tokenPanelSubtitle")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadTokenStatus()}
                    disabled={loadingTokenStatus}
                    className={`${videoUi.secondaryButton} h-9`}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingTokenStatus ? "animate-spin" : ""}`}
                    />{" "}
                    {t("tokenRefreshStatus")}
                  </button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className={`rounded-xl p-3 ${videoUi.inset}`}>
                    <p className={`text-[11px] ${videoUi.textMuted}`}>
                      {t("tokenWorkerLabel")}
                    </p>
                    <p className={`mt-1 text-sm font-semibold ${videoUi.textPrimary}`}>
                      {tokenStatus?.workerConfigured
                        ? t("tokenWorkerConfigured")
                        : t("tokenWorkerUnconfigured")}
                    </p>
                  </div>
                  <div className={`rounded-xl p-3 ${videoUi.inset}`}>
                    <p className={`text-[11px] ${videoUi.textMuted}`}>
                      {t("tokenManualLabel")}
                    </p>
                    <p className={`mt-1 text-sm font-semibold ${videoUi.textPrimary}`}>
                      {tokenStatus?.manual.configured
                        ? `${tokenStatus.manual.usable ? t("tokenManualReady") : t("tokenManualNeedsReplace")} · ••••••${tokenStatus.manual.suffix}`
                        : t("tokenManualNotSaved")}
                    </p>
                  </div>
                  <div className={`rounded-xl p-3 ${videoUi.inset}`}>
                    <p className={`text-[11px] ${videoUi.textMuted}`}>
                      {t("tokenPriorityLabel")}
                    </p>
                    <p className={`mt-1 text-sm font-semibold ${videoUi.textPrimary}`}>
                      {tokenStatus?.activeSource === "session-worker"
                        ? t("tokenWorkerLabel")
                        : tokenStatus?.activeSource === "manual"
                          ? t("tokenSourceManual")
                          : tokenStatus?.activeSource === "environment"
                            ? t("tokenSourceEnv")
                            : t("tokenSourceNone")}
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                  <form
                    onSubmit={saveManualToken}
                    className={`rounded-xl border p-4 ${videoUi.divider}`}
                  >
                    <label className={`text-sm font-semibold ${videoUi.textSecondary}`}>
                      {t("tokenManualInputLabel")}
                      <div className="mt-2 flex gap-2">
                        <input
                          type={showManualToken ? "text" : "password"}
                          autoComplete="off"
                          spellCheck={false}
                          minLength={16}
                          maxLength={4096}
                          required
                          value={manualToken}
                          onChange={(event) =>
                            setManualToken(event.target.value)
                          }
                          placeholder={t("tokenManualInputPlaceholder")}
                          className={`h-11 min-w-0 flex-1 px-3 font-mono text-sm ${videoUi.input}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowManualToken((current) => !current)
                          }
                          className={`${videoUi.secondaryButton} h-11`}
                        >
                          {showManualToken ? t("tokenHide") : t("tokenShow")}
                        </button>
                      </div>
                    </label>
                    <p className="mt-2 text-[11px] leading-4 text-amber-700 dark:text-amber-300">
                      {t("tokenSensitiveWarning")}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={
                          savingManualToken || manualToken.trim().length < 16
                        }
                        className={`${videoUi.primaryButton} h-10`}
                      >
                        {savingManualToken
                          ? t("tokenSaving")
                          : t("tokenSaveButton")}
                      </button>
                      {tokenStatus?.manual.configured && (
                        <button
                          type="button"
                          onClick={() => setRemoveManualTokenOpen(true)}
                          disabled={savingManualToken}
                          className={`${videoUi.dangerButton} h-10`}
                        >
                          {t("tokenDeleteButton")}
                        </button>
                      )}
                    </div>
                  </form>

                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs leading-5 text-[#465A78] dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-slate-300">
                    <h3 className="text-sm font-bold text-[#174EA6] dark:text-blue-300">
                      {t("tokenGuideTitle")}
                    </h3>
                    <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                      <li>{t("tokenGuideStep1")}</li>
                      <li>{t("tokenGuideStep2")}</li>
                      <li>{t("tokenGuideStep3")}</li>
                      <li>{t("tokenGuideStep4")}</li>
                    </ol>
                    <p className="mt-3 rounded-lg bg-white/80 p-2.5 dark:bg-slate-950/50">
                      {t("tokenGuideNote")}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {!configured && (
              <div
                role="alert"
                className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200"
              >
                <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  {t("notConfiguredWarningPrefix")}{" "}
                  <code>martech100_be/.env</code>
                  {t("notConfiguredWarningSuffix")}
                </span>
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200"
              >
                <CheckIcon className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200"
              >
                <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {loading ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((item) => (
                  <div
                    key={item}
                    className="h-52 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
                  />
                ))}
              </div>
            ) : visibleAccounts.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleAccounts.map((account) => {
                  const isPublic = account.connectionType === "PUBLIC_CRAWL";
                  const canViewVideos =
                    isPublic || account.scopes.includes("video.list");
                  const isCardSyncing = syncingOpenId === account.openId;
                  const externalUrl =
                    account.publicChannelUrl ||
                    (account.publicUsername
                      ? `https://www.tiktok.com/@${account.publicUsername}`
                      : null);

                  return (
                    <VideoChannelCard
                      key={account.openId}
                      avatar={
                        account.avatarUrl ? (
                          <Image
                            src={account.avatarUrl}
                            alt={t("avatarAlt", { name: account.displayName })}
                            width={48}
                            height={48}
                            unoptimized
                            className="h-12 w-12 rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                            <TikTokIcon className="h-6 w-6" />
                          </span>
                        )
                      }
                      name={account.displayName}
                      handle={
                        account.publicUsername
                          ? `@${account.publicUsername}`
                          : account.openId
                      }
                      connectionKind={isPublic ? "public" : "oauth"}
                      connectionLabel={u(isPublic ? "public" : "oauth")}
                      metrics={[
                        {
                          label: t("followerLabel"),
                          value: account.followerCount?.toLocaleString() ?? "—",
                        },
                        {
                          label: u("videoCount"),
                          value: account.videoCount?.toLocaleString() ?? "—",
                        },
                        {
                          label:
                            !isPublic && account.accessExpiresAt
                              ? t("accessTokenLabel")
                              : u("syncStatus"),
                          value:
                            !isPublic && account.accessExpiresAt
                              ? t("accessTokenExpires", {
                                  date: formatDate(account.accessExpiresAt),
                                })
                              : formatSyncStatus(account.lastSyncStatus),
                        },
                      ]}
                      lastSyncedAt={account.lastSyncedAt}
                      syncError={account.lastSyncError}
                      adminLabel={account.admin?.username ?? null}
                      actions={
                        <>
                          {canViewVideos ? (
                            <Link
                              href={`/workspace/tiktok/videos?${new URLSearchParams({ channel: account.openId })}`}
                              className={`h-8 px-2.5 ${videoUi.secondaryButton}`}
                            >
                              <Video className="h-3.5 w-3.5" />
                              {u("viewVideos")}
                            </Link>
                          ) : (
                            <button
                              type="button" disabled={!configured || startingOAuth} onClick={() => void startOAuth()}
                              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-2.5 text-xs font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
                              title={t("grantContentPermissionTitle")}
                            >
                              <Video className="h-3.5 w-3.5" />
                              {t("grantContentPermission")}
                            </button>
                          )}
                          {!isPublic &&
                            !account.scopes.includes("user.info.stats") && (
                              <button
                                type="button" disabled={!configured || startingOAuth} onClick={() => void startOAuth()}
                                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-2.5 text-xs font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
                                title={t("grantStatsPermissionTitle")}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                {t("grantStatsPermission")}
                              </button>
                            )}
                          <button
                            type="button"
                            disabled={syncing || syncingOpenId !== null}
                            className={`h-8 px-2.5 ${videoUi.secondaryButton}`}
                            onClick={() => void syncOne(account.openId)}
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                isCardSyncing ? "animate-spin" : ""
                              }`}
                            />
                            {isCardSyncing ? u("syncing") : u("sync")}
                          </button>
                          {externalUrl && (
                            <a
                              href={externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              title={t("openChannel")}
                              aria-label={t("openChannel")}
                              className={`h-8 px-2 ${videoUi.secondaryButton}`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setDisconnectTarget(account)}
                            title={
                              isPublic
                                ? u("removeData")
                                : t("disconnectButton")
                            }
                            className={`h-8 px-2.5 ${videoUi.dangerButton}`}
                          >
                            {isPublic ? (
                              <Trash2 className="h-3.5 w-3.5" />
                            ) : (
                              <Unplug className="h-3.5 w-3.5" />
                            )}
                            {isPublic ? u("removeData") : t("disconnectButton")}
                          </button>
                        </>
                      }
                    />
                  );
                })}
              </div>
            ) : (
              <div
                className={`${videoUi.card} flex flex-col items-center justify-center gap-3 px-6 py-14 text-center`}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                  <TikTokIcon className="h-6 w-6" />
                </span>
                <div className="space-y-1">
                  <h3 className={`text-sm font-semibold ${videoUi.textPrimary}`}>
                    {t("emptyTitle")}
                  </h3>
                  <p className={`max-w-md text-xs ${videoUi.textMuted}`}>
                    {t("emptyDescription")}
                  </p>
                </div>
                {accounts.length === 0 && (
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button
                      type="button" disabled={!configured || startingOAuth} onClick={() => void startOAuth()}
                      className={`h-9 ${videoUi.primaryButton} ${
                        !configured ? "pointer-events-none opacity-50" : ""
                      }`}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {t("oauthConnectButton")}
                    </button>
                    <button
                      type="button"
                      disabled={!publicCrawl.enabled}
                      onClick={() => setShowPublicConnect(true)}
                      className={`h-9 ${videoUi.secondaryButton}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {u("public")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <ConfirmDialog
          open={disconnectTarget !== null}
          title={t("disconnectDialogTitle")}
          description={
            disconnectTarget?.connectionType === "PUBLIC_CRAWL"
              ? t("disconnectDialogDescriptionPublic", {
                  name: disconnectTarget.displayName,
                })
              : t("disconnectDialogDescriptionOauth", {
                  name:
                    disconnectTarget?.displayName ?? t("defaultDisconnectName"),
                })
          }
          confirmLabel={
            disconnectTarget?.connectionType === "PUBLIC_CRAWL"
              ? u("removeData")
              : t("disconnectButton")
          }
          destructive
          busy={disconnecting}
          onConfirm={() => void disconnectAccount()}
          onCancel={() => setDisconnectTarget(null)}
        />
        <ConfirmDialog
          open={removeManualTokenOpen}
          title={t("removeTokenDialogTitle")}
          description={t("removeTokenDialogDescription")}
          confirmLabel={t("removeTokenDialogConfirm")}
          destructive
          busy={savingManualToken}
          onConfirm={() => void removeManualToken()}
          onCancel={() => setRemoveManualTokenOpen(false)}
        />
      </div>
    </>
  );
}
