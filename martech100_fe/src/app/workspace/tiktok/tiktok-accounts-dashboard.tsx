"use client";

import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  ChevronRightIcon,
  RefreshIcon,
  TikTokIcon,
  VideoIcon,
} from "@/app/workspace/components/icons";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import { apiFetch, ApiError } from "@/lib/api-client";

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

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Bạn đã hủy hoặc từ chối cấp quyền trên TikTok.",
  invalid_state:
    "Phiên kết nối không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.",
  missing_code: "TikTok không trả về mã xác thực.",
  missing_config: "Server chưa có đủ biến môi trường TikTok Sandbox.",
  callback_failed: "Không thể hoàn tất kết nối TikTok.",
  token_exchange_failed: "Không thể đổi mã xác thực lấy TikTok token.",
  user_info_failed: "Đã nhận token nhưng không thể tải hồ sơ TikTok.",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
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
};

export function TikTokAccountsDashboard({
  initialAccounts,
  configured,
  publicCrawl,
  loadError,
  connected,
  connectedAccount,
  oauthError,
}: TikTokAccountsDashboardProps) {
  const t = useTranslations("workspaceTiktok.accountsDashboard");
  const [accounts, setAccounts] = useState<TikTokAccount[]>(initialAccounts);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (oauthError) {
      return (
        OAUTH_ERROR_MESSAGES[oauthError] ||
        `Kết nối TikTok thất bại (${oauthError}).`
      );
    }
    return loadError || null;
  });
  const [notice, setNotice] = useState<string | null>(() =>
    connected
      ? t("connectedNotice", {
          account: connectedAccount || t("defaultAccountName"),
        })
      : null,
  );
  const [searchValue, setSearchValue] = useState("");
  const [disconnectTarget, setDisconnectTarget] =
    useState<TikTokAccount | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [showPublicConnect, setShowPublicConnect] = useState(false);
  const [publicChannelUrl, setPublicChannelUrl] = useState("");
  const [connectingPublic, setConnectingPublic] = useState(false);
  const [showTokenSettings, setShowTokenSettings] = useState(false);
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
          : "Không thể tải tài khoản TikTok.",
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (connected || oauthError) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [connected, oauthError]);

  const visibleAccounts = useMemo(() => {
    const query = searchValue.trim().toLocaleLowerCase("vi");
    if (!query) return accounts;
    return accounts.filter(
      (account) =>
        account.displayName.toLocaleLowerCase("vi").includes(query) ||
        account.openId.toLocaleLowerCase("vi").includes(query),
    );
  }, [accounts, searchValue]);

  const syncAccounts = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await syncAllTikTok({
        onProgress: (job) =>
          setNotice(
            `Đang đồng bộ ${job.completed}/${job.total}${job.currentAccount ? ` · ${job.currentAccount}` : ""}`,
          ),
      });
      await loadAccounts();
      setNotice(
        payload.failed.length
          ? `Đã đồng bộ, nhưng ${payload.failed.length} tài khoản cần kết nối lại.`
          : "Đã lưu hồ sơ, thống kê và video TikTok mới nhất vào database.",
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không thể đồng bộ TikTok.",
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
        payload.warning || `Đã ngắt kết nối ${disconnectTarget.displayName}.`,
      );
      setDisconnectTarget(null);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : "Không thể ngắt kết nối TikTok.",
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
        { method: "POST", body: JSON.stringify({ channelUrl: publicChannelUrl.trim() }) },
      );
      await loadAccounts();
      setNotice(
        `Đã kết nối kênh ${payload.account?.displayName || "TikTok"} bằng dữ liệu công khai.`,
      );
      setPublicChannelUrl("");
      setShowPublicConnect(false);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : "Không thể đọc kênh TikTok công khai.",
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
          : "Không thể đọc trạng thái token TikTok.",
      );
    } finally {
      setLoadingTokenStatus(false);
    }
  }, []);

  const toggleTokenSettings = () => {
    setShowTokenSettings((current) => {
      if (!current && !tokenStatus) void loadTokenStatus();
      return !current;
    });
  };

  const saveManualToken = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingManualToken(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await apiFetch<TikTokTokenStatus>("tiktok/session-token/manual", {
        method: "PUT",
        body: JSON.stringify({ msToken: manualToken.trim() }),
      });
      setTokenStatus(payload);
      setManualToken("");
      setShowManualToken(false);
      setNotice("Đã mã hóa và lưu msToken dự phòng trên backend.");
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : "Không thể lưu msToken.",
      );
    } finally {
      setSavingManualToken(false);
    }
  };

  const removeManualToken = async () => {
    setSavingManualToken(true);
    setError(null);
    try {
      const payload = await apiFetch<TikTokTokenStatus>("tiktok/session-token/manual", {
        method: "DELETE",
      });
      setTokenStatus(payload);
      setRemoveManualTokenOpen(false);
      setNotice("Đã xóa msToken dự phòng khỏi backend.");
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError || caughtError instanceof Error
          ? caughtError.message
          : "Không thể xóa msToken dự phòng.",
      );
    } finally {
      setSavingManualToken(false);
    }
  };

  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="dashboard-reveal mb-4">
          <div>
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#71819A] dark:text-slate-400"
            >
              <Link href="/" className="hover:text-[#2563EB]">
                Martech100
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span className="text-[#465A78] dark:text-slate-300">
                {t("breadcrumbCurrent")}
              </span>
            </nav>
            <h1 className="text-[28px] font-bold tracking-[-0.04em] text-[#13213A] dark:text-white">
              {t("title")}
            </h1>
            <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-400">
              Kết nối bằng OAuth hoặc URL kênh công khai và quản lý tập trung
              trong Social Hub.
            </p>
          </div>
        </header>

        <section
          aria-label="Thao tác tài khoản TikTok"
          className="dashboard-reveal mb-5 flex flex-col gap-4 rounded-2xl border border-[#E5EBF5] bg-white p-3 shadow-[0_8px_30px_rgba(29,55,99,0.04)] dark:border-slate-800 dark:bg-[#111827] sm:p-4 xl:flex-row xl:items-center xl:justify-between"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.12em] text-[#8A98AE] dark:text-slate-500">
              Quản lý dữ liệu
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={syncAccounts}
                disabled={syncing || loading || accounts.length === 0}
                className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-[#DCE4F1] bg-[#F8FAFD] px-4 text-sm font-semibold text-[#415674] transition hover:border-[#B8C9E3] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshIcon
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                Đồng bộ
              </button>
              <button
                type="button"
                onClick={toggleTokenSettings}
                aria-expanded={showTokenSettings}
                className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-4 text-sm font-semibold transition ${
                  showTokenSettings
                    ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-500/50 dark:bg-blue-500/10 dark:text-blue-300"
                    : "border-[#DCE4F1] bg-[#F8FAFD] text-[#415674] hover:border-[#B8C9E3] hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <TikTokIcon className="h-4 w-4" />
                Cấu hình token
              </button>
            </div>
          </div>

          <div className="hidden h-8 w-px bg-[#E5EBF5] dark:bg-slate-700 xl:block" />

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center xl:ml-auto">
            <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.12em] text-[#8A98AE] dark:text-slate-500">
              Thêm tài khoản
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <a
                href="/api/tiktok/oauth/start"
                aria-disabled={!configured}
                onClick={(event) => {
                  if (!configured) event.preventDefault();
                }}
                className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#DCE4F1] bg-white px-4 text-sm font-semibold text-[#17243D] transition hover:border-[#AFC1DE] hover:bg-[#F8FAFD] dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 ${
                  configured ? "" : "pointer-events-none opacity-50"
                }`}
              >
                <TikTokIcon className="h-4 w-4" />
                Kết nối OAuth
              </a>
              <button
                type="button"
                onClick={() => setShowPublicConnect((current) => !current)}
                disabled={!publicCrawl.enabled}
                aria-expanded={showPublicConnect}
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <TikTokIcon className="h-4 w-4" />
                Kết nối URL
              </button>
            </div>
          </div>
        </section>

        {showPublicConnect && (
          <form
            onSubmit={connectPublicChannel}
            className="mb-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-5 dark:border-blue-900/60 dark:bg-blue-950/20"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
              <label className="min-w-0 flex-1 text-sm font-semibold text-[#31435F] dark:text-slate-200">
                {t("publicUrlLabel")}
                <input
                  type="url"
                  required
                  value={publicChannelUrl}
                  onChange={(event) => setPublicChannelUrl(event.target.value)}
                  placeholder={t("publicUrlPlaceholder")}
                  className="mt-2 h-11 w-full rounded-xl border border-[#C7D5EA] bg-white px-4 font-normal text-[#17243D] outline-none transition focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowPublicConnect(false)}
                  className="h-11 rounded-xl border border-[#C7D5EA] bg-white px-4 text-sm font-semibold text-[#526581] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={connectingPublic || !publicChannelUrl.trim()}
                  className="h-11 rounded-xl bg-[#2563EB] px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {connectingPublic ? "Đang crawl..." : "Kết nối kênh"}
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-[#64748B] dark:text-slate-400">
              Hệ thống dùng {publicCrawl.source} để đọc hồ sơ, thống kê và tối
              đa {publicCrawl.maxVideos} video công khai. Phương thức này không
              cần thêm tài khoản vào Sandbox và chỉ có quyền đọc.
            </p>
          </form>
        )}

        {showTokenSettings && (
          <section className="mb-4 rounded-2xl border border-[#DCE4F1] bg-white p-5 shadow-[0_8px_30px_rgba(29,55,99,0.05)] dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                  Token đọc dữ liệu TikTok công khai
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#71819A] dark:text-slate-400">
                  Worker tự động luôn được ưu tiên. msToken nhập tại đây chỉ
                  được dùng khi worker không cấp được token.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadTokenStatus()}
                disabled={loadingTokenStatus}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#DCE4F1] px-3 text-xs font-semibold text-[#526581] disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
              >
                <RefreshIcon
                  className={`h-3.5 w-3.5 ${loadingTokenStatus ? "animate-spin" : ""}`}
                />{" "}
                Làm mới trạng thái
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[#F5F7FB] p-3 dark:bg-slate-900">
                <p className="text-[11px] text-[#8290A8]">Worker tự động</p>
                <p className="mt-1 text-sm font-semibold text-[#31435F] dark:text-slate-200">
                  {tokenStatus?.workerConfigured
                    ? "Đã cấu hình"
                    : "Chưa cấu hình"}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F7FB] p-3 dark:bg-slate-900">
                <p className="text-[11px] text-[#8290A8]">Token thủ công</p>
                <p className="mt-1 text-sm font-semibold text-[#31435F] dark:text-slate-200">
                  {tokenStatus?.manual.configured
                    ? `${tokenStatus.manual.usable ? "Sẵn sàng" : "Cần thay mới"} · ••••••${tokenStatus.manual.suffix}`
                    : "Chưa lưu"}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F7FB] p-3 dark:bg-slate-900">
                <p className="text-[11px] text-[#8290A8]">Nguồn đang ưu tiên</p>
                <p className="mt-1 text-sm font-semibold text-[#31435F] dark:text-slate-200">
                  {tokenStatus?.activeSource === "session-worker"
                    ? "Worker tự động"
                    : tokenStatus?.activeSource === "manual"
                      ? "Token thủ công"
                      : tokenStatus?.activeSource === "environment"
                        ? "Biến môi trường"
                        : "Chưa có token"}
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
              <form
                onSubmit={saveManualToken}
                className="rounded-xl border border-[#E5EBF5] p-4 dark:border-slate-700"
              >
                <label className="text-sm font-semibold text-[#31435F] dark:text-slate-200">
                  Nhập msToken dự phòng
                  <div className="mt-2 flex gap-2">
                    <input
                      type={showManualToken ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      minLength={16}
                      maxLength={4096}
                      required
                      value={manualToken}
                      onChange={(event) => setManualToken(event.target.value)}
                      placeholder="Dán giá trị msToken"
                      className="h-11 min-w-0 flex-1 rounded-xl border border-[#C7D5EA] bg-white px-3 font-mono text-sm text-[#17243D] outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowManualToken((current) => !current)}
                      className="h-11 rounded-xl border border-[#C7D5EA] px-3 text-xs font-semibold text-[#526581] dark:border-slate-700 dark:text-slate-300"
                    >
                      {showManualToken ? "Ẩn" : "Hiện"}
                    </button>
                  </div>
                </label>
                <p className="mt-2 text-[11px] leading-4 text-amber-700 dark:text-amber-300">
                  Đây là dữ liệu phiên nhạy cảm. Chỉ nhập trên thiết bị quản trị
                  và không gửi token qua chat hoặc ảnh chụp màn hình.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={
                      savingManualToken || manualToken.trim().length < 16
                    }
                    className="h-10 rounded-xl bg-[#2563EB] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingManualToken ? "Đang lưu..." : "Lưu token dự phòng"}
                  </button>
                  {tokenStatus?.manual.configured && (
                    <button
                      type="button"
                      onClick={() => setRemoveManualTokenOpen(true)}
                      disabled={savingManualToken}
                      className="h-10 rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-600 dark:border-rose-500/30 dark:text-rose-300"
                    >
                      Xóa token đã lưu
                    </button>
                  )}
                </div>
              </form>

              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs leading-5 text-[#465A78] dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-slate-300">
                <h3 className="text-sm font-bold text-[#174EA6] dark:text-blue-300">
                  Cách lấy đúng msToken
                </h3>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                  <li>
                    Mở <strong>tiktok.com</strong> bằng Chrome và đăng nhập tài
                    khoản được phép sử dụng.
                  </li>
                  <li>
                    Nhấn <strong>F12</strong> hoặc <strong>⌥⌘I</strong>, chọn
                    tab <strong>Network</strong> rồi tải lại trang.
                  </li>
                  <li>
                    Chọn một request gửi tới <strong>www.tiktok.com</strong>, mở
                    mục <strong>Cookies → Request Cookies</strong>.
                  </li>
                  <li>
                    Tìm cookie có tên chính xác <strong>msToken</strong>, sao
                    chép riêng phần <strong>Value</strong> và dán vào ô bên
                    trái.
                  </li>
                </ol>
                <p className="mt-3 rounded-lg bg-white/80 p-2.5 dark:bg-slate-950/50">
                  Nếu thấy nhiều cookie cùng tên, dùng giá trị thực sự xuất hiện
                  trong <strong>Request Cookies</strong>; đây là cookie Chrome
                  đã gửi cho request đó.
                </p>
              </div>
            </div>
          </section>
        )}

        {!configured && (
          <div
            role="alert"
            className="mb-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200"
          >
            <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              Backend chưa có cấu hình TikTok OAuth. Hãy thêm Client Key, Client
              Secret và Redirect URI vào <code>martech100_be/.env</code>, rồi
              khởi động lại backend.
            </span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-4 flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200"
          >
            <CheckIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200"
          >
            <AlertIcon className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_8px_30px_rgba(29,55,99,0.05)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                Kênh đã kết nối
              </h2>
              <p className="mt-1 text-xs text-[#71819A] dark:text-slate-400">
                {accounts.length} tài khoản đã lưu trong database
              </p>
            </div>
          </div>

          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="h-40 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"
                />
              ))}
            </div>
          ) : visibleAccounts.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleAccounts.map((account) => (
                <article
                  key={account.openId}
                  className="dashboard-hover-lift rounded-xl border border-[#E5EBF5] p-4 dark:border-slate-700"
                >
                  <div className="flex items-center gap-3">
                    {account.avatarUrl ? (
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
                    )}
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-[#17243D] dark:text-white">
                        {account.displayName}
                      </h3>
                      <p
                        className="truncate text-[11px] text-[#8290A8]"
                        title={
                          account.publicUsername
                            ? `@${account.publicUsername}`
                            : account.openId
                        }
                      >
                        {account.publicUsername
                          ? `@${account.publicUsername}`
                          : account.openId}
                      </p>
                      {account.admin && (
                        <p className="mt-0.5 truncate text-[11px] font-medium text-blue-600 dark:text-blue-300">
                          Admin: {account.admin.username}
                        </p>
                      )}
                    </div>
                  </div>
                  <dl className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8290A8]">Phương thức</dt>
                      <dd className="text-right font-medium text-[#465A78] dark:text-slate-300">
                        {account.connectionType === "PUBLIC_CRAWL"
                          ? "Dữ liệu công khai"
                          : "TikTok OAuth"}
                      </dd>
                    </div>
                    {account.connectionType === "OAUTH" &&
                      account.accessExpiresAt && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-[#8290A8]">Access token</dt>
                          <dd className="text-right text-[#465A78] dark:text-slate-300">
                            Hết hạn {formatDate(account.accessExpiresAt)}
                          </dd>
                        </div>
                      )}
                    {account.connectionType === "PUBLIC_CRAWL" && (
                      <div className="flex justify-between gap-3">
                        <dt className="text-[#8290A8]">Follower</dt>
                        <dd className="text-right text-[#465A78] dark:text-slate-300">
                          {account.followerCount?.toLocaleString("vi-VN") ??
                            "—"}
                        </dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8290A8]">Cập nhật</dt>
                      <dd className="text-right text-[#465A78] dark:text-slate-300">
                        {account.lastSyncedAt
                          ? formatDate(account.lastSyncedAt)
                          : "Chưa đồng bộ"}
                      </dd>
                    </div>
                  </dl>
                  {account.lastSyncError && (
                    <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-[11px] leading-4 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                      {account.lastSyncError}
                    </p>
                  )}
                  <div className="mt-4 border-t border-[#E5EBF5] pt-3 dark:border-slate-700">
                    {account.scopes.includes("video.list") ? (
                      <Link
                        href={`/workspace/tiktok/accounts/${encodeURIComponent(account.openId)}/videos`}
                        className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#EEF4FF] text-xs font-semibold text-[#2563EB] transition hover:bg-[#E0EBFF] dark:bg-blue-500/15 dark:text-blue-300"
                      >
                        <VideoIcon className="h-4 w-4" />
                        {t("viewContent")}
                      </Link>
                    ) : (
                      <a
                        href="/api/tiktok/oauth/start"
                        className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-amber-50 text-xs font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
                        title={t("grantContentPermissionTitle")}
                      >
                        <VideoIcon className="h-4 w-4" />
                        {t("grantContentPermission")}
                      </a>
                    )}
                    {account.connectionType === "OAUTH" &&
                      !account.scopes.includes("user.info.stats") && (
                        <a
                          href="/api/tiktok/oauth/start"
                          className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-amber-50 text-xs font-semibold text-amber-700 transition hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
                          title="Chọn đúng tài khoản này trên TikTok để cấp quyền user.info.stats"
                        >
                          <RefreshIcon className="h-4 w-4" />
                          Cấp quyền thống kê
                        </a>
                      )}
                    <button
                      type="button"
                      onClick={() => setDisconnectTarget(account)}
                      className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-rose-200 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10"
                    >
                      <CloseIcon className="h-4 w-4" />
                      {t("disconnectButton")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="flex min-h-60 flex-col items-center justify-center rounded-xl border border-dashed border-[#CED8E8] bg-[#FAFBFE] px-6 text-center dark:border-slate-700 dark:bg-slate-900/50">
              <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                <TikTokIcon className="h-7 w-7" />
              </span>
              <h3 className="font-semibold text-[#17243D] dark:text-white">
                Chưa có tài khoản TikTok
              </h3>
              <p className="mt-1 max-w-md text-sm text-[#71819A] dark:text-slate-400">
                Kết nối bằng OAuth hoặc nhập URL kênh TikTok công khai để bắt
                đầu.
              </p>
            </div>
          )}
        </section>
        <ConfirmDialog
          open={disconnectTarget !== null}
          title="Ngắt kết nối TikTok?"
          description={
            disconnectTarget?.connectionType === "PUBLIC_CRAWL"
              ? `Kênh ${disconnectTarget.displayName} và toàn bộ video, bình luận, thống kê đã crawl sẽ bị xóa khỏi hệ thống.`
              : `Tài khoản ${disconnectTarget?.displayName ?? "TikTok"} sẽ bị thu hồi quyền và toàn bộ video, bình luận, thống kê đã đồng bộ của tài khoản này sẽ bị xóa khỏi hệ thống.`
          }
          confirmLabel="Ngắt kết nối"
          destructive
          busy={disconnecting}
          onConfirm={() => void disconnectAccount()}
          onCancel={() => setDisconnectTarget(null)}
        />
        <ConfirmDialog
          open={removeManualTokenOpen}
          title="Xóa msToken dự phòng?"
          description="Worker tự động và token trong biến môi trường vẫn được giữ nguyên. Khi worker không hoạt động, hệ thống sẽ không còn dùng token thủ công này để dự phòng."
          confirmLabel="Xóa token"
          destructive
          busy={savingManualToken}
          onConfirm={() => void removeManualToken()}
          onCancel={() => setRemoveManualTokenOpen(false)}
        />
      </main>
    </DashboardShell>
  );
}
