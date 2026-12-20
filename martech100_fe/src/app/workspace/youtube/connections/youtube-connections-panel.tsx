"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  Search,
  SquarePlay,
  Trash2,
  Unplug,
  Users,
  Video,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { OrganizationsTab } from "@/app/settings/organizations-tab";
import { apiFetch, ApiError } from "@/lib/api-client";
import {
  choiceFilterCodec,
  positiveNumberFilterCodec,
  textFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import {
  VideoChannelCard,
  VideoPageHeader,
  formatVideoCompact,
  formatVideoNumber,
  videoUi,
} from "@/app/workspace/video-shared";
import type { YouTubeChannel } from "../youtube-types";

type AccountsTab = "accounts" | "organization";
type ConnectionFilter = "all" | "oauth" | "public";

const TAB_CODEC = choiceFilterCodec<AccountsTab>(["accounts", "organization"]);
const FILTER_CODEC = choiceFilterCodec<ConnectionFilter>([
  "all",
  "oauth",
  "public",
]);

type ChannelsResponse = {
  channels: YouTubeChannel[];
  page: number;
  total: number;
  hasMore: boolean;
  summary?: {
    channelTotal: number;
    connectedChannelTotal: number;
    storedVideoTotal: number;
  };
};

export function YouTubeConnectionsPanel() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải tài khoản YouTube…
        </p>
      }
    >
      <YouTubeAccountsHub />
    </Suspense>
  );
}

function YouTubeAccountsHub() {
  const t = useTranslations("workspaceYoutube");
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useUrlFilterState<AccountsTab>(
    "tab",
    "accounts",
    TAB_CODEC,
  );
  const [filterKind, setFilterKind] = useUrlFilterState<ConnectionFilter>(
    "type",
    "all",
    FILTER_CODEC,
  );
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [page, setPage] = useUrlFilterState(
    "page",
    1,
    positiveNumberFilterCodec,
  );

  const [data, setData] = useState<ChannelsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const [trackOpen, setTrackOpen] = useState(false);
  const [trackChannelId, setTrackChannelId] = useState("");
  const [addingTrack, setAddingTrack] = useState(false);

  const [disconnectTarget, setDisconnectTarget] =
    useState<YouTubeChannel | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<YouTubeChannel | null>(null);
  const [deleting, setDeleting] = useState(false);

  const ytResult = searchParams.get("youtube");
  const ytError = searchParams.get("error");
  const [error, setError] = useState<string | null>(() => {
    if (ytResult !== "error") return null;
    return ytError === "denied"
      ? "Bạn đã hủy hoặc từ chối cấp quyền YouTube trên Google."
      : "Kết nối YouTube chưa thành công. Hãy thử lại hoặc kiểm tra cấu hình OAuth.";
  });
  const [notice, setNotice] = useState<string | null>(() =>
    ytResult === "connected"
      ? "Đã kết nối kênh YouTube qua Google OAuth thành công."
      : null,
  );

  useEffect(() => {
    if (!ytResult && !ytError) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("youtube");
    url.searchParams.delete("error");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, [ytResult, ytError]);

  const mockAuth = process.env.NEXT_PUBLIC_USE_MOCK_AUTH === "true";

  const loadChannels = useCallback(
    async (pageNum: number, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch<ChannelsResponse>(
          `youtube/channels?page=${pageNum}`,
          { signal },
        );
        if (!signal?.aborted) setData(res);
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : "Không tải được danh sách kênh YouTube.",
          );
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch YouTube channels from API on page change
    void loadChannels(page, controller.signal);
    return () => controller.abort();
  }, [loadChannels, page]);

  const visibleChannels = useMemo(() => {
    const list = data?.channels ?? [];
    const q = query.trim().toLocaleLowerCase("vi");
    return list.filter((ch) => {
      if (filterKind === "oauth" && ch.managementStatus !== "CONNECTED")
        return false;
      if (filterKind === "public" && ch.managementStatus === "CONNECTED")
        return false;
      if (q) {
        const hay = `${ch.title} ${ch.customUrl ?? ""} ${ch.id}`.toLocaleLowerCase("vi");
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.channels, filterKind, query]);

  const oauthCount = useMemo(
    () =>
      (data?.channels ?? []).filter((c) => c.managementStatus === "CONNECTED")
        .length,
    [data?.channels],
  );
  const publicCount = (data?.channels?.length ?? 0) - oauthCount;

  const connectOAuth = async () => {
    setConnecting(true);
    setError(null);
    try {
      const result = await apiFetch<{ url?: string }>(
        "youtube/oauth/authorize-url",
      );
      if (!result.url) throw new Error("Không tạo được liên kết Google OAuth.");
      window.location.assign(result.url);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không kết nối được YouTube.",
      );
      setConnecting(false);
    }
  };

  const handleSyncAll = async () => {
    if (syncingAll) return;
    setSyncingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        total: number;
        synced: number;
        failed: Array<{ title: string }>;
      }>("youtube/sync", { method: "POST" });
      setNotice(
        res.failed.length
          ? `Đã đồng bộ ${res.synced}/${res.total} kênh (${res.failed.length} kênh lỗi).`
          : `Đã đồng bộ xong ${res.synced} kênh YouTube.`,
      );
      await loadChannels(page);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể đồng bộ tất cả kênh.",
      );
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOne = async (channel: YouTubeChannel) => {
    if (syncingId) return;
    setSyncingId(channel.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ synced?: number }>(
        `youtube/channels/${encodeURIComponent(channel.id)}/sync`,
        { method: "POST" },
      );
      setNotice(
        `Đã đồng bộ ${res.synced ?? 0} video cho kênh “${channel.title}”.`,
      );
      await loadChannels(page);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không đồng bộ được kênh này.",
      );
    } finally {
      setSyncingId(null);
    }
  };

  const handleAddPublicChannel = async (event: React.FormEvent) => {
    event.preventDefault();
    const id = trackChannelId.trim();
    if (!id || addingTrack) return;
    setAddingTrack(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("youtube/channels", {
        method: "POST",
        body: JSON.stringify({ channelId: id }),
      });
      setTrackChannelId("");
      setTrackOpen(false);
      setNotice("Đã thêm kênh theo dõi công khai thành công.");
      await loadChannels(1);
      setPage(1);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thêm được kênh công khai. Hãy nhập Channel ID hợp lệ (bắt đầu bằng UC…).",
      );
    } finally {
      setAddingTrack(false);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget || disconnecting) return;
    setDisconnecting(true);
    setError(null);
    try {
      await apiFetch(
        `youtube/connections/${encodeURIComponent(disconnectTarget.id)}`,
        { method: "DELETE" },
      );
      setNotice(
        `Đã ngắt kết nối OAuth kênh “${disconnectTarget.title}”. Dữ liệu video đã lưu vẫn được giữ lại.`,
      );
      setDisconnectTarget(null);
      await loadChannels(page);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể ngắt kết nối kênh.",
      );
    } finally {
      setDisconnecting(false);
    }
  };

  const handleDeleteData = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(
        `youtube/connections/${encodeURIComponent(deleteTarget.id)}/data`,
        { method: "DELETE" },
      );
      setNotice(
        `Đã xóa dữ liệu kênh “${deleteTarget.title}” khỏi hệ thống (kênh và video trên YouTube vẫn giữ nguyên).`,
      );
      setDeleteTarget(null);
      if (data?.channels.length === 1 && page > 1) setPage(page - 1);
      else await loadChannels(page);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể xóa dữ liệu kênh.",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        title="Ngắt kết nối Google OAuth?"
        description={`Kênh “${disconnectTarget?.title ?? ""}” sẽ chuyển sang trạng thái chỉ theo dõi. Video và báo cáo đã lưu vẫn giữ nguyên.`}
        confirmLabel={t("accounts.disconnect")}
        destructive
        busy={disconnecting}
        onConfirm={() => void handleDisconnect()}
        onCancel={() => {
          if (!disconnecting) setDisconnectTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Xóa dữ liệu kênh khỏi Martech100?"
        description={`Toàn bộ dữ liệu video và báo cáo của kênh “${deleteTarget?.title ?? ""}” trên Martech100 sẽ bị xóa. Kênh và video trên YouTube không bị ảnh hưởng.`}
        confirmLabel={t("accounts.deleteData")}
        destructive
        busy={deleting}
        onConfirm={() => void handleDeleteData()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />

      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.accounts") },
          ]}
          title={t("accounts.title")}
          description={t("accounts.description")}
          actions={
            <>
              <Link
                href="/workspace/youtube/guide"
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                {t("accounts.guide")}
              </Link>
              <button
                type="button"
                disabled={syncingAll || loading}
                onClick={() => void handleSyncAll()}
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingAll ? "animate-spin" : ""}`}
                />
                {syncingAll ? t("common.syncing") : t("common.syncAll")}
              </button>
              <button
                type="button"
                disabled={mockAuth}
                onClick={() => setTrackOpen((v) => !v)}
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("accounts.trackPublic")}
              </button>
              <button
                type="button"
                disabled={connecting || mockAuth}
                onClick={() => void connectOAuth()}
                className={`h-9 ${videoUi.primaryButton} ${videoUi.focusRing}`}
              >
                <Link2 className="h-3.5 w-3.5" />
                {connecting ? "Đang chuyển Google…" : t("accounts.connectOAuth")}
              </button>
            </>
          }
        />

        {/* Inline add public channel drawer */}
        {trackOpen && (
          <form
            onSubmit={(e) => void handleAddPublicChannel(e)}
            className={`${videoUi.card} flex flex-wrap items-end gap-3 p-4`}
          >
            <div className="min-w-[240px] flex-1">
              <label
                className={`mb-1 block text-xs font-semibold ${videoUi.textSecondary}`}
              >
                Channel ID YouTube công khai (ví dụ: UC_x5XG1OV2P6uZZ5FSM9Ttw)
              </label>
              <input
                required
                value={trackChannelId}
                onChange={(e) => setTrackChannelId(e.target.value)}
                placeholder="Nhập Channel ID (UC…)"
                className={`h-9 w-full px-3 text-xs ${videoUi.input}`}
              />
            </div>
            <button
              type="submit"
              disabled={addingTrack || !trackChannelId.trim()}
              className={`h-9 ${videoUi.primaryButton}`}
            >
              {addingTrack ? "Đang thêm…" : "Thêm theo dõi"}
            </button>
            <button
              type="button"
              onClick={() => setTrackOpen(false)}
              aria-label="Đóng"
              className={`h-9 px-2.5 ${videoUi.secondaryButton}`}
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        )}

        {/* Unified 2-Tab Bar */}
        <div className={`flex items-center gap-1 border-b ${videoUi.divider}`}>
          <button
            type="button"
            onClick={() => setActiveTab("accounts")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
              activeTab === "accounts"
                ? "border-[#2563EB] text-[#2563EB] dark:border-[#60A5FA] dark:text-[#60A5FA]"
                : `border-transparent ${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("accounts.tabAccounts")} ({data?.total ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("organization")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
              activeTab === "organization"
                ? "border-[#2563EB] text-[#2563EB] dark:border-[#60A5FA] dark:text-[#60A5FA]"
                : `border-transparent ${videoUi.textSecondary} hover:text-[#13213A] dark:hover:text-white`
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            {t("accounts.tabOrganization")}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            {error}
          </div>
        )}
        {notice && !error && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
          >
            {notice}
          </div>
        )}

        {activeTab === "organization" ? (
          <section className={`${videoUi.card} p-5`}>
            <OrganizationsTab platform="youtube" />
          </section>
        ) : (
          <div className="space-y-4">
            {/* Search & Kind filter */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className={`inline-flex rounded-xl p-0.5 ${videoUi.inset}`}
                role="group"
                aria-label="Lọc loại kết nối"
              >
                {(
                  [
                    {
                      id: "all" as const,
                      label: `${t("accounts.filterAll")} (${data?.channels.length ?? 0})`,
                    },
                    {
                      id: "oauth" as const,
                      label: `${t("accounts.filterOAuth")} (${oauthCount})`,
                    },
                    {
                      id: "public" as const,
                      label: `${t("accounts.filterPublic")} (${publicCount})`,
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

              <label
                className={`flex h-9 w-full items-center gap-2 px-3 sm:w-72 ${videoUi.input}`}
              >
                <Search className={`h-3.5 w-3.5 shrink-0 ${videoUi.textMuted}`} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("accounts.searchPlaceholder")}
                  className="w-full bg-transparent text-xs outline-none"
                />
              </label>
            </div>

            {loading ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-52 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]"
                  />
                ))}
              </div>
            ) : visibleChannels.length === 0 ? (
              <div
                className={`${videoUi.card} flex flex-col items-center justify-center gap-3 px-6 py-14 text-center`}
              >
                <SquarePlay className={`h-9 w-9 ${videoUi.textMuted}`} />
                <p className={`max-w-md text-sm ${videoUi.textSecondary}`}>
                  {t("common.noChannels")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={connecting || mockAuth}
                    onClick={() => void connectOAuth()}
                    className={`h-9 ${videoUi.primaryButton}`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {t("accounts.connectOAuth")}
                  </button>
                  <button
                    type="button"
                    disabled={mockAuth}
                    onClick={() => setTrackOpen(true)}
                    className={`h-9 ${videoUi.secondaryButton}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("accounts.trackPublic")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleChannels.map((ch) => {
                  const isOAuth = ch.managementStatus === "CONNECTED";
                  return (
                    <VideoChannelCard
                      key={ch.id}
                      avatar={
                        ch.thumbnail ? (
                          <Image
                            unoptimized
                            src={`/api/youtube/image?url=${encodeURIComponent(ch.thumbnail)}`}
                            alt={ch.title}
                            width={48}
                            height={48}
                            className="h-12 w-12 rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                            <SquarePlay className="h-5 w-5" />
                          </span>
                        )
                      }
                      name={ch.title}
                      handle={ch.customUrl ?? ch.id}
                      connectionKind={isOAuth ? "oauth" : "public"}
                      connectionLabel={
                        isOAuth
                          ? t("common.oauthBadge")
                          : t("common.publicBadge")
                      }
                      lastSyncedAt={ch.lastSyncedAt}
                      metrics={[
                        {
                          label: t("accounts.subscribers"),
                          value: formatVideoCompact(ch.subscribers),
                        },
                        {
                          label: t("accounts.videos"),
                          value: formatVideoNumber(
                            ch.storedVideoCount ?? ch.videoCount,
                          ),
                        },
                        {
                          label: t("accounts.totalViews"),
                          value: formatVideoCompact(ch.views),
                        },
                      ]}
                      actions={
                        <>
                          <Link
                            href={`/workspace/youtube/videos?channel=${encodeURIComponent(ch.id)}`}
                            className={`h-8 px-2.5 ${videoUi.secondaryButton}`}
                          >
                            <Video className="h-3.5 w-3.5" />
                            {t("accounts.viewVideos")}
                          </Link>
                          <button
                            type="button"
                            disabled={syncingId === ch.id}
                            onClick={() => void handleSyncOne(ch)}
                            className={`h-8 px-2.5 ${videoUi.secondaryButton}`}
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${syncingId === ch.id ? "animate-spin" : ""}`}
                            />
                            {t("common.sync")}
                          </button>
                          <a
                            href={`https://www.youtube.com/channel/${encodeURIComponent(ch.id)}`}
                            target="_blank"
                            rel="noreferrer"
                            title={t("common.openYoutube")}
                            className={`h-8 px-2 ${videoUi.secondaryButton}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          {isOAuth && (
                            <button
                              type="button"
                              onClick={() => setDisconnectTarget(ch)}
                              title={t("accounts.disconnect")}
                              className={`h-8 px-2.5 ${videoUi.secondaryButton}`}
                            >
                              <Unplug className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ch)}
                            title={t("accounts.deleteData")}
                            className={`h-8 px-2.5 ${videoUi.dangerButton}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      }
                    />
                  );
                })}
              </div>
            )}

            {(page > 1 || data?.hasMore) && (
              <div className="flex items-center justify-between pt-1">
                <span className={`text-xs ${videoUi.textMuted}`}>
                  Trang {page}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage(page - 1)}
                    className={`h-8 ${videoUi.secondaryButton}`}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={!data?.hasMore || loading}
                    onClick={() => setPage(page + 1)}
                    className={`h-8 ${videoUi.secondaryButton}`}
                  >
                    Tiếp
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
