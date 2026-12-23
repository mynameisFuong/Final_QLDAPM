"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useUrlFilterState } from "@/lib/use-url-filter-state";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useOrganization } from "@/context/OrganizationContext";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { downloadWorkbook } from "@/lib/excel-export";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import { ChevronDown, Eye, Film, Heart, TrendingUp, Users } from "lucide-react";
import { FilterBar } from "@/app/workspace/components";
import { WorkspaceConnectEmptyState } from "@/app/components/ui-primitives";
import {
  TikTokPageHeader,
  TikTokPeriodFilter,
  VideoStatGrid,
  formatTikTokError,
  videoPanel,
  videoControl,
  videoButton,
  videoUi,
  type VideoPeriod,
} from "../workspace-ui";
import {
  channelCodec,
  metricCodec,
  omitDefaultCodec,
  periodRangeCodec,
  videoRange,
  validRange,
} from "../workspace-filters";
import { addCalendarDays, vietnamDay } from "./report-date-range";
import { ReportTrendWidgets } from "./report-trend-widgets";
import {
  summarizeContent,
  DEFAULT_FILTERS,
  type TopContent,
} from "./report-filters";
import { buildMarketingWorkbook } from "./marketing-excel-report";
type TikTokVideo = {
  id: string;
  title?: string;
  video_description?: string;
  share_url?: string;
  create_time?: number;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  duration?: number;
  accountOpenId: string;
  accountName: string;
  admin?: { id: string; username: string; email?: string } | null;
};

type TikTokMarketingResponse = {
  source?: "database";
  lastSyncedAt?: string | null;
  accounts: Array<{
    openId: string;
    displayName: string;
    scopes: string[];
    connectedAt?: string;
    lastSyncedAt?: string | null;
    lastSyncStatus?: string;
    lastSyncError?: string | null;
    admin?: { id: string; username: string; email?: string } | null;
  }>;
  videos: TikTokVideo[];
  metricsTimeline: Array<{
    date: string;
    accountOpenId: string;
    accountName: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    interactions: number;
    capturedAt: string | null;
  }>;
  summary: {
    accountCount: number;
    readableAccountCount: number;
    videoCount: number;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    interactions: number;
    engagementRate: number | null;
    followers: number;
    followerGrowth: number | null;
  };
  accountStats: Array<{
    openId: string;
    accountName: string;
    admin?: { id: string; username: string; email?: string } | null;
    followerCount: number;
    followingCount: number;
    likesCount: number;
    videoCount: number;
    growth: { change: number; baselineAt?: string; currentAt?: string } | null;
  }>;
  warnings: Array<{
    openId?: string;
    accountName: string;
    admin?: { id: string; username: string; email?: string } | null;
    message: string;
  }>;
};

export function MarketingDashboard() {
  const t = useTranslations("workspaceTiktok.unified");
  const { user } = useAuth();
  const [channel, setChannel] = useUrlFilterState(
    "channel",
    "all",
    channelCodec,
  );
  const [admin, setAdmin] = useUrlFilterState("admin", "all", channelCodec);
  const defaultPeriodRange = useMemo(() => {
    const defaultTo = vietnamDay(new Date());
    return {
      period: "30" as VideoPeriod,
      from: addCalendarDays(defaultTo, -29),
      to: defaultTo,
    };
  }, []);
  const reportPeriodCodec = useMemo(() => periodRangeCodec("30"), []);
  const [periodRange, setPeriodRange] = useUrlFilterState(
    "period",
    defaultPeriodRange,
    reportPeriodCodec,
  );
  const { period, from, to } = periodRange;
  const reportMetricCodec = useMemo(
    () => omitDefaultCodec(metricCodec, "views"),
    [],
  );
  const [metric, setMetric] = useUrlFilterState(
    "metric",
    "views",
    reportMetricCodec,
  );
  const [data, setData] = useState<TikTokMarketingResponse | null>(null);
  const [admins, setAdmins] = useState<Array<{ id: string; username: string }>>(
    [],
  );
  const { activeOrg: organization } = useOrganization();
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const range = videoRange(period, from, to);
  const valid = validRange(range.from, range.to);
  useEffect(() => {
    const controller = new AbortController();
    if (user?.role === "admin")
      void apiFetch<Array<{ id: string; username: string }>>("users", {
        signal: controller.signal,
      })
        .then(setAdmins)
        .catch(() => undefined);
    return () => controller.abort();
  }, [user?.role]);
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ from: range.from, to: range.to });
    if (user?.role === "admin" && admin !== "all") query.set("adminId", admin);
    void apiFetch<TikTokMarketingResponse>(`tiktok/marketing?${query}`, {
      signal: controller.signal,
    })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setError(null);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setData(null);
          setError(e instanceof Error ? e.message : t("loadError"));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [range.from, range.to, admin, user?.role, refresh, valid, t]);
  const accounts = useMemo(
    () =>
      (data?.accounts ?? []).filter(
        (a) => channel === "all" || a.openId === channel,
      ),
    [data, channel],
  );
  const content = useMemo<TopContent[]>(
    () =>
      (data?.videos ?? [])
        .filter((v) => channel === "all" || v.accountOpenId === channel)
        .map((v) => {
          const interactions =
            (v.like_count ?? 0) + (v.comment_count ?? 0) + (v.share_count ?? 0);
          return {
            id: v.id,
            platform: "TikTok",
            accountId: v.accountOpenId,
            channel: v.accountName,
            title: v.title || v.video_description || v.id,
            publishedAt: v.create_time
              ? new Date(v.create_time * 1000).toISOString()
              : undefined,
            views: v.view_count,
            likes: v.like_count ?? 0,
            comments: v.comment_count ?? 0,
            shares: v.share_count ?? 0,
            interactions,
            engagementRate: v.view_count
              ? (interactions / v.view_count) * 100
              : undefined,
            url: v.share_url,
            admin: v.admin,
          };
        }),
    [data, channel],
  );
  const totals = summarizeContent(content);
  const stats = (data?.accountStats ?? []).filter((a) =>
    accounts.some((selected) => selected.openId === a.openId),
  );
  const followers = stats.reduce((sum, a) => sum + a.followerCount, 0);
  const number = (value: number) =>
    new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
      value,
    );
  async function sync() {
    setSyncing(true);
    setSyncError(null);
    try {
      if (channel !== "all") {
        await apiFetch("tiktok/sync", {
          method: "POST",
          body: JSON.stringify({ openId: channel }),
        });
      } else {
        const result = await syncAllTikTok({
          adminId:
            user?.role === "admin" && admin !== "all" ? admin : undefined,
        });
        if (result.failed.length)
          setSyncError(t("syncFailed", { count: result.failed.length }));
      }
      setRefresh((n) => n + 1);
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : t("loadError"));
    } finally {
      setSyncing(false);
    }
  }
  function exportExcel() {
    downloadWorkbook(
      `tiktok-${range.from}-${range.to}`,
      buildMarketingWorkbook({
        organization,
        currentUser: user ? { username: user.username, role: user.role } : null,
        selectedAdminLabel:
          user?.role === "admin"
            ? (admins.find((a) => a.id === admin)?.username ?? t("allAdmins"))
            : (user?.username ?? ""),
        range,
        filters: { ...DEFAULT_FILTERS, platform: "TikTok", accountId: channel },
        summary: {
          ...totals,
          followers,
          followerGrowth: stats.some((a) => a.growth !== null)
            ? stats.reduce((sum, a) => sum + (a.growth?.change ?? 0), 0)
            : null,
          accountCount: accounts.length,
          inboxCount: null,
          unreadInbox: 0,
          tiktokVideoCount: content.length,
          facebookPostCount: 0,
          publishedContent: content.length,
        },
        content,
        accounts,
        accountStats: stats,
        warnings: (data?.warnings ?? []).filter(
          (w) => !w.openId || accounts.some((a) => a.openId === w.openId),
        ),
      }),
    );
  }
  return (
    <DashboardShell
      platform="tiktok"
      activeItem="reports"
      searchValue=""
      onSearchChange={() => undefined}
      searchPlaceholder="Tìm báo cáo, video TikTok..."
      mobileTitle={t("reportsTitle")}
    >
      <main id="main-content" className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <TikTokPageHeader
          page="reports"
          actions={
            <>
              {user?.role === "admin" && (
                <button
                  type="button"
                  className={videoButton}
                  disabled={syncing}
                  onClick={() => void sync()}
                >
                  {t(syncing ? "syncing" : "sync")}
                </button>
              )}
              <button
                type="button"
                className={`${videoUi.primaryButton} h-9`}
                disabled={loading || !data || !valid}
                onClick={exportExcel}
              >
                {t("export")}
              </button>
            </>
          }
        />
        <div className="mb-5">
          <FilterBar label={t("period")}>
            <span className="relative inline-flex shrink-0 items-center">
              <select
                aria-label={t("channel")}
                className={`${videoControl} appearance-none pr-8`}
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="all">{t("allChannels")}</option>
                {(data?.accounts ?? []).map((a) => (
                  <option key={a.openId} value={a.openId}>
                    {a.displayName}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-app-ink-muted" aria-hidden="true" />
            </span>
            {user?.role === "admin" && (
              <span className="relative inline-flex shrink-0 items-center">
                <select
                  aria-label={t("admin")}
                  className={`${videoControl} appearance-none pr-8`}
                  value={admin}
                  onChange={(e) => {
                    setLoading(true);
                    setAdmin(e.target.value);
                  }}
                >
                  <option value="all">{t("allAdmins")}</option>
                  {admins.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.username}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-app-ink-muted" aria-hidden="true" />
              </span>
            )}
            <TikTokPeriodFilter
              period={period}
              from={from}
              to={to}
              onPeriod={(value) => {
                setLoading(true);
                setPeriodRange((prev) => ({ ...prev, period: value }));
              }}
              onFrom={(value) => {
                setLoading(true);
                setPeriodRange((prev) => ({ ...prev, from: value }));
              }}
              onTo={(value) => {
                setLoading(true);
                setPeriodRange((prev) => ({ ...prev, to: value }));
              }}
            />
          </FilterBar>
        </div>
        {(!valid || error || syncError) && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          >
            <span className="min-w-0 flex-1">
              {!valid ? t("invalidRange") : formatTikTokError(error || syncError)}
            </span>
            {valid && (
              <Link
                href="/platforms/connections?platform=tiktok&manage=tiktok"
                className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100"
              >
                Kiểm tra kết nối
              </Link>
            )}
          </div>
        )}
        {valid && (
          <>
            <VideoStatGrid
              loading={loading}
              items={[
                {
                  label: t("views"),
                  value: totals.views,
                  icon: Eye,
                  tone: "blue",
                },
                {
                  label: t("interactions"),
                  value: totals.interactions,
                  icon: Heart,
                  tone: "rose",
                },
                {
                  label: t("followers"),
                  value: followers,
                  icon: Users,
                  tone: "emerald",
                },
                {
                  label: t("videosMetric"),
                  value: content.length,
                  icon: Film,
                  tone: "violet",
                },
                {
                  label: t("er"),
                  value: totals.engagementRate,
                  displayValue:
                    totals.engagementRate === null
                      ? "—"
                      : `${number(totals.engagementRate)}%`,
                  icon: TrendingUp,
                  tone: "amber",
                },
              ]}
            />
            <ReportTrendWidgets
              content={content}
              from={range.from}
              to={range.to}
              loading={loading}
              metric={metric}
              onMetric={setMetric}
            />
            <section className={`mt-4 ${videoPanel}`}>
              <div className="mb-4 flex justify-between gap-3">
                <h2 className="font-bold dark:text-white">{t("topVideos")}</h2>
                <Link
                  className="text-sm text-blue-600"
                  href={`/workspace/tiktok/videos?${new URLSearchParams({
                    ...(channel !== "all" ? { channel } : {}),
                    period,
                    ...(period === "custom"
                      ? { from: range.from, to: range.to }
                      : {}),
                    sort: "engagement",
                  })}`}
                >
                  {t("viewAll")}
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm dark:text-slate-200">
                  <thead>
                    <tr>
                      {["videos", "channel", "views", "interactions"].map(
                        (label) => (
                          <th key={label} className="p-3">
                            {t(label)}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {[...content]
                      .sort(
                        (a, b) =>
                          b.interactions - a.interactions ||
                          (b.views ?? 0) - (a.views ?? 0),
                      )
                      .slice(0, 10)
                      .map((v) => (
                        <tr
                          key={`${v.accountId}:${v.id}`}
                          className="border-t border-slate-100 dark:border-slate-700"
                        >
                          <td className="max-w-md p-3">
                            {v.url ? (
                              <a
                                href={v.url}
                                target="_blank"
                                rel="noreferrer"
                                className="line-clamp-2 text-blue-600"
                              >
                                {v.title}
                              </a>
                            ) : (
                              v.title
                            )}
                          </td>
                          <td className="p-3">{v.channel}</td>
                          <td className="p-3">{number(v.views ?? 0)}</td>
                          <td className="p-3">{number(v.interactions)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!content.length && !loading && (data?.accounts ?? []).length === 0 ? (
                  <div className="p-4">
                    <WorkspaceConnectEmptyState
                      platform="tiktok"
                      title="Chưa có kênh TikTok nào được kết nối"
                      description="Kết nối tài khoản TikTok để đồng bộ video, lượt xem, tương tác và xuất báo cáo hiệu suất."
                      ctaLabel="Kết nối TikTok ngay"
                      steps={["Kết nối tài khoản TikTok", "Đồng bộ dữ liệu video", "Xem báo cáo hiệu suất"]}
                    />
                  </div>
                ) : !content.length ? (
                  <p className="p-4 text-app-ink-muted">
                    {t(loading ? "loading" : "empty")}
                  </p>
                ) : null}
              </div>
            </section>
          </>
        )}
      </main>
    </DashboardShell>
  );
}
