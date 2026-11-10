"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import {
  AlertIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CommentIcon,
  DownloadIcon,
  ExternalLinkIcon,
  InboxIcon,
  LikeIcon,
  PlayIcon,
  RefreshIcon,
  ShareIcon,
  TikTokIcon,
} from "@/app/workspace/components/icons";
import type { AggregatedPost } from "@/app/workspace/facebook/types";
import { ReportFilterPanel } from "./report-filter-panel";
import { ReportTrendWidgets } from "./report-trend-widgets";
import { addCalendarDays, reportBounds, vietnamDay } from "./report-date-range";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiError } from "@/lib/api-client";
import { downloadWorkbook } from "@/lib/excel-export";
import { syncAllTikTok } from "@/lib/tiktok-sync-client";
import {
  buildMarketingWorkbook,
  type OrganizationReportContext,
} from "./marketing-excel-report";
import {
  accountMatchesReportFilters,
  DEFAULT_FILTERS,
  filterReportContent,
  SORT_OPTIONS,
  summarizeContent,
  type ReportFilters,
  type TopContent,
} from "./report-filters";

type PeriodDays = 7 | 30 | 90 | 365;
type PeriodSelection = PeriodDays | "custom";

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

type InboxConversation = {
  id: string;
  updatedTime?: string;
  unreadCount: number;
};

type DashboardData = {
  tiktok: TikTokMarketingResponse | null;
  facebookPosts: AggregatedPost[];
  inbox: InboxConversation[];
  errors: Partial<Record<"tiktok" | "facebook" | "inbox", string>>;
  loadedAt: number;
};

const compactNumber = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const regularNumber = new Intl.NumberFormat("vi-VN");

function formatNumber(value: number) {
  return value >= 10_000
    ? compactNumber.format(value)
    : regularNumber.format(value);
}

function formatDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
}

async function getJson<T>(
  url: string,
  signal: AbortSignal,
  genericError: (status: number) => string,
): Promise<T> {
  try {
    return await apiFetch<T>(url, { signal });
  } catch (error) {
    if (error instanceof ApiError) throw new Error(error.message || genericError(error.status));
    throw error;
  }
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
  tone: "blue" | "violet" | "emerald" | "amber" | "pink";
}) {
  const tones = {
    blue: {
      icon: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
      bar: "bg-[#4B8AF7]",
    },
    violet: {
      icon: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
      bar: "bg-[#A56BF2]",
    },
    emerald: {
      icon: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
      bar: "bg-[#48D3BC]",
    },
    amber: {
      icon: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
      bar: "bg-[#FDB04B]",
    },
    pink: {
      icon: "bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300",
      bar: "bg-[#F472B6]",
    },
  };

  return (
    <article className="dashboard-hover-lift relative flex min-h-[156px] flex-col overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_6px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] sm:p-[18px]">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone].icon}`}
        >
          {icon}
        </span>
        <p
          className="min-w-0 truncate text-[13px] font-semibold leading-5 tracking-[-0.01em] text-[#536784] dark:text-slate-300"
          title={label}
        >
          {label}
        </p>
      </div>
      <p className="mt-3 text-[28px] font-bold leading-none tracking-[-0.04em] text-[#13213A] dark:text-white sm:text-[30px]">
        {value}
      </p>
      <p
        className="mt-2 line-clamp-2 min-h-10 text-[12px] font-normal leading-5 text-[#71819A] dark:text-slate-400"
        title={detail}
      >
        {detail}
      </p>
      <span
        aria-hidden="true"
        className={`absolute inset-x-4 bottom-0 h-0.5 rounded-full opacity-70 ${tones[tone].bar}`}
      />
    </article>
  );
}

function SourceBadge({
  ok,
  label,
  detail,
}: {
  ok: boolean;
  label: string;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[#E5EBF4] bg-[#FAFBFD] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${ok ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"}`}
      >
        {ok ? (
          <CheckIcon className="h-4 w-4" />
        ) : (
          <AlertIcon className="h-4 w-4" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-[#263956] dark:text-slate-200">
          {label}
        </span>
        <span className="block truncate text-[11px] text-[#8492A8] dark:text-slate-500">
          {detail}
        </span>
      </span>
    </div>
  );
}

const unavailableMetrics = [
  {
    name: "Reach & Impressions",
    reason:
      "Cần Meta Page/Post Insights hoặc nguồn TikTok Analytics; Display API hiện tại không trả về reach.",
  },
  {
    name: "Cảm xúc tiêu cực",
    reason:
      "Ẩn bài và report không có trong các endpoint/scope hiện đang kết nối.",
  },
  {
    name: "Giữ chân video",
    reason:
      "TikTok Display API chỉ có tổng view; chưa có watch time hay retention curve.",
  },
  {
    name: "Click link & CTR",
    reason:
      "Cần số link click và impression từ Insights hoặc hệ thống tracking link riêng.",
  },
  {
    name: "CPC & Cost per message",
    reason:
      "Cần kết nối Meta Ads API, ad account, spend, clicks và messaging results.",
  },
];

export function MarketingDashboard() {
  const t = useTranslations("workspaceTiktok.marketingDashboard");
  const tFilters = useTranslations("workspaceTiktok.reportFilters");
  const { user } = useAuth();
  const [admins, setAdmins] = useState<Array<{ id: string; username: string }>>(
    [],
  );
  const [organization, setOrganization] =
    useState<OrganizationReportContext>(null);
  const [selectedAdminId, setSelectedAdminId] = useState("all");
  const [period, setPeriod] = useState<PeriodSelection>(30);
  const [customFrom, setCustomFrom] = useState(() =>
    addCalendarDays(vietnamDay(new Date()), -29),
  );
  const [customTo, setCustomTo] = useState(() => vietnamDay(new Date()));
  const [filters, setFilters] = useState<ReportFilters>({
    ...DEFAULT_FILTERS,
    platform: "TikTok",
  });
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [data, setData] = useState<DashboardData>({
    tiktok: null,
    facebookPosts: [],
    inbox: [],
    errors: {},
    loadedAt: 0,
  });
  const todayDay = vietnamDay(new Date());
  const range = useMemo(
    () =>
      period === "custom"
        ? { from: customFrom, to: customTo }
        : { from: addCalendarDays(todayDay, 1 - period), to: todayDay },
    [customFrom, customTo, period, todayDay],
  );
  const bounds = reportBounds(range.from, range.to);
  const rangeLabel =
    period === "custom"
      ? `${range.from} – ${range.to}`
      : `${period} ngày gần nhất`;

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<OrganizationReportContext>("organizations/me", { signal: controller.signal })
      .then(setOrganization)
      .catch(() => {
        if (!controller.signal.aborted) setOrganization(null);
      });
    if (user?.role === "admin") {
      apiFetch<Array<{ id: string; username: string }>>("users", { signal: controller.signal })
        .then(setAdmins)
        .catch(() => {
          if (!controller.signal.aborted) setAdmins([]);
        });
    }
    return () => controller.abort();
  }, [user?.role]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      const genericError = (status: number) =>
        t("genericLoadError", { status });
      const [tiktokResult, postsResult, inboxResult] = await Promise.allSettled(
        [
          getJson<TikTokMarketingResponse>(
            `tiktok/marketing?${new URLSearchParams({ days: String(period === "custom" ? 30 : period), from: range.from, to: range.to, ...(selectedAdminId !== "all" ? { adminId: selectedAdminId } : {}) })}`,
            controller.signal,
            genericError,
          ),
          getJson<{ posts: AggregatedPost[] }>(
            "/api/facebook/posts?page=1&pageSize=500",
            controller.signal,
            genericError,
          ),
          getJson<{ conversations: InboxConversation[] }>(
            "/api/facebook/inbox",
            controller.signal,
            genericError,
          ),
        ],
      );

      if (controller.signal.aborted) return;

      setData({
        tiktok: tiktokResult.status === "fulfilled" ? tiktokResult.value : null,
        facebookPosts:
          postsResult.status === "fulfilled" ? postsResult.value.posts : [],
        inbox:
          inboxResult.status === "fulfilled"
            ? inboxResult.value.conversations
            : [],
        errors: {
          ...(tiktokResult.status === "rejected" && {
            tiktok: tiktokResult.reason.message,
          }),
          ...(postsResult.status === "rejected" && {
            facebook: postsResult.reason.message,
          }),
          ...(inboxResult.status === "rejected" && {
            inbox: inboxResult.reason.message,
          }),
        },
        loadedAt: Date.now(),
      });
      setLoading(false);
    }

    void load();
    return () => controller.abort();
  }, [period, range.from, range.to, refreshKey, selectedAdminId, t]);

  const facebookPosts = useMemo(
    () =>
      data.facebookPosts.filter((post) => {
        const time = post.createdTime ? Date.parse(post.createdTime) : NaN;
        return time >= bounds.start && time < bounds.endExclusive;
      }),
    [bounds.start, bounds.endExclusive, data.facebookPosts],
  );
  const activeInbox = useMemo(
    () =>
      data.inbox.filter((conversation) => {
        const time = conversation.updatedTime
          ? Date.parse(conversation.updatedTime)
          : NaN;
        return time >= bounds.start && time < bounds.endExclusive;
      }),
    [bounds.start, bounds.endExclusive, data.inbox],
  );

  const content = useMemo<TopContent[]>(
    () => [
      ...(data.tiktok?.videos ?? []).map((video) => {
        const interactions =
          (video.like_count ?? 0) +
          (video.comment_count ?? 0) +
          (video.share_count ?? 0);
        return {
          id: `tiktok-${video.id}`,
          platform: "TikTok" as const,
          accountId: video.accountOpenId,
          channel: video.accountName,
          title: video.title || video.video_description || `Video ${video.id}`,
          searchText: video.video_description,
          publishedAt: video.create_time
            ? new Date(video.create_time * 1000).toISOString()
            : undefined,
          views: video.view_count,
          likes: video.like_count ?? 0,
          comments: video.comment_count ?? 0,
          shares: video.share_count ?? 0,
          interactions,
          engagementRate:
            (video.view_count ?? 0) > 0
              ? (interactions / (video.view_count ?? 1)) * 100
              : undefined,
          durationSeconds: video.duration,
          syncStatus: data.tiktok?.accounts.find(
            (account) => account.openId === video.accountOpenId,
          )?.lastSyncStatus,
          url: video.share_url,
          admin: video.admin,
        };
      }),
      ...facebookPosts.map((post) => {
        const likes = post.metrics.reactions ?? 0;
        const comments = post.metrics.comments ?? 0;
        const shares = post.metrics.shares ?? 0;
        return {
          id: `facebook-${post.id}`,
          platform: "Facebook" as const,
          accountId: post.pageId,
          channel: post.pageName,
          title: post.message || `Bài viết ${post.id}`,
          publishedAt: post.createdTime,
          likes,
          comments,
          shares,
          interactions: likes + comments + shares,
          views: undefined,
          engagementRate: undefined,
          url: post.permalinkUrl,
        };
      }),
    ],
    [data.tiktok, facebookPosts],
  );

  const filteredContent = useMemo(
    () => filterReportContent(content, filters),
    [content, filters],
  );
  const includeTikTok = filters.platform !== "Facebook";
  const includeFacebook = filters.platform !== "TikTok";
  const reportTitle =
    filters.platform === "Facebook"
      ? "Báo cáo Facebook"
      : filters.platform === "all"
        ? "Báo cáo Marketing"
        : "Báo cáo TikTok";
  const reportTikTokAccounts = useMemo(
    () =>
      includeTikTok
        ? (data.tiktok?.accounts ?? []).filter((account) =>
            accountMatchesReportFilters(account, filters),
          )
        : [],
    [data.tiktok?.accounts, filters, includeTikTok],
  );
  const report = useMemo(() => {
    const tiktokVideos = filteredContent.filter(
      (item) => item.platform === "TikTok",
    );
    const facebookContent = filteredContent.filter(
      (item) => item.platform === "Facebook",
    );
    const tiktok = summarizeContent(tiktokVideos);
    const facebook = summarizeContent(facebookContent);
    const accountIds = new Set(
      reportTikTokAccounts.map((account) => account.openId),
    );
    const accountStats = includeTikTok
      ? (data.tiktok?.accountStats ?? []).filter((account) =>
          accountIds.has(account.openId),
        )
      : [];
    const followerGrowth =
      accountStats.length > 0 && accountStats.every((account) => account.growth)
        ? accountStats.reduce(
            (sum, account) => sum + (account.growth?.change ?? 0),
            0,
          )
        : null;

    return {
      views: tiktok.views,
      followers: accountStats.reduce(
        (sum, account) => sum + account.followerCount,
        0,
      ),
      followerGrowth,
      accountCount: reportTikTokAccounts.length,
      statsAccountCount: accountStats.length,
      interactions: tiktok.interactions + facebook.interactions,
      engagementRate: tiktok.engagementRate,
      inboxCount: includeFacebook ? activeInbox.length : null,
      unreadInbox: includeFacebook
        ? activeInbox.reduce((sum, item) => sum + item.unreadCount, 0)
        : 0,
      likes: tiktok.likes + facebook.likes,
      comments: tiktok.comments + facebook.comments,
      shares: tiktok.shares + facebook.shares,
      tiktokInteractions: tiktok.interactions,
      facebookInteractions: facebook.interactions,
      tiktokVideoCount: tiktokVideos.length,
      facebookPostCount: facebookContent.length,
      publishedContent: filteredContent.length,
    };
  }, [
    activeInbox,
    data.tiktok,
    filteredContent,
    includeFacebook,
    includeTikTok,
    reportTikTokAccounts,
  ]);

  const exportExcel = useCallback(() => {
    const matchingAccountIds = new Set(
      reportTikTokAccounts.map((account) => account.openId),
    );
    const selectedAdminLabel =
      selectedAdminId === "all"
        ? user?.role === "admin"
          ? "Tất cả tài khoản quản trị trong tổ chức"
          : (user?.username ?? "Tài khoản hiện tại")
        : selectedAdminId === user?.id
          ? user.username
          : (admins.find((admin) => admin.id === selectedAdminId)?.username ??
            selectedAdminId);
    const sheets = buildMarketingWorkbook({
      organization,
      currentUser: user ? { username: user.username, role: user.role } : null,
      selectedAdminLabel,
      range,
      filters,
      summary: report,
      content: filteredContent,
      accounts: reportTikTokAccounts,
      accountStats: (data.tiktok?.accountStats ?? []).filter((account) =>
        matchingAccountIds.has(account.openId),
      ),
      warnings: (data.tiktok?.warnings ?? []).filter(
        (warning) => !warning.openId || matchingAccountIds.has(warning.openId),
      ),
    });
    downloadWorkbook(
      `bao-cao-marketing-${filters.platform.toLowerCase()}-${range.from}-${range.to}`,
      sheets,
    );
  }, [
    admins,
    data.tiktok,
    filteredContent,
    filters,
    organization,
    range,
    report,
    reportTikTokAccounts,
    selectedAdminId,
    user,
  ]);

  const maxChannelInteractions = Math.max(
    report.tiktokInteractions,
    report.facebookInteractions,
    1,
  );
  const syncTikTok = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const result = await syncAllTikTok({
        adminId: selectedAdminId !== "all" ? selectedAdminId : undefined,
        onProgress: (job) =>
          setSyncNotice(
            `Đang đồng bộ ${job.completed}/${job.total}${job.currentAccount ? ` · ${job.currentAccount}` : ""}`,
          ),
      });
      setSyncNotice(
        result.failed.length
          ? `Đã hoàn tất lượt đồng bộ; ${result.failed.length} tài khoản chưa cập nhật được. Dữ liệu cũ được giữ nguyên.`
          : "Đã lưu dữ liệu TikTok mới nhất vào database.",
      );
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setSyncNotice(
        error instanceof Error ? error.message : "Không thể đồng bộ TikTok.",
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <DashboardShell
      platform="tiktok"
      activeItem="reports"
      searchValue={filters.search}
      onSearchChange={(search) =>
        setFilters((current) => ({ ...current, search }))
      }
      searchPlaceholder="Tìm nội dung, #hashtag hoặc tên kênh..."
      mobileTitle="Báo cáo marketing"
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <header className="dashboard-reveal mb-4 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400"
            >
              <Link href="/" className="transition hover:text-[#2563EB]">
                Martech100
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span
                aria-current="page"
                className="text-[#465A78] dark:text-slate-300"
              >
                {reportTitle}
              </span>
            </nav>
            <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em] text-[#13213A] dark:text-white sm:text-[28px]">
              {reportTitle}
            </h1>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              Theo dõi nội dung và tương tác từ các tài khoản đã kết nối, dựa
              trên dữ liệu đồng bộ. Video được tính theo ngày đăng trong khoảng
              thời gian đã chọn; lượt xem và tương tác là số hiện tại của các
              video đó.
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-wrap items-end gap-2 xl:w-auto xl:justify-end">
            {user?.role === "admin" && (
              <label className="block w-full sm:w-[170px]">
                <span className="sr-only">Lọc theo admin</span>
                <select
                  value={selectedAdminId}
                  onChange={(event) => {
                    setSelectedAdminId(event.target.value);
                    setFilters((current) => ({ ...current, accountId: "all" }));
                  }}
                  className="h-9 w-full rounded-lg border border-[#DCE4F0] bg-white px-3 text-xs font-semibold text-[#31435F] outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">Tất cả</option>
                  {user && <option value={user.id}>{user.username}</option>}
                  {admins.map((admin) => (
                    <option key={admin.id} value={admin.id}>
                      {admin.username}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="relative block w-full sm:w-[150px]">
              <span className="sr-only">{t("periodFilterLabel")}</span>
              <CalendarIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#52627A] dark:text-slate-400" />
              <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#52627A] dark:text-slate-400" />
              <select
                value={period}
                onChange={(event) => {
                  if (event.target.value === "custom") {
                    setCustomFrom(range.from);
                    setCustomTo(range.to);
                    setPeriod("custom");
                  } else setPeriod(Number(event.target.value) as PeriodDays);
                }}
                className="h-9 w-full appearance-none rounded-lg border border-[#DCE4F0] bg-white pl-8 pr-5 text-xs font-semibold text-[#31435F] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value={7}>7 ngày qua</option>
                <option value={30}>30 ngày qua</option>
                <option value={90}>90 ngày qua</option>
                <option value={365}>365 ngày qua</option>
                <option value="custom">Tùy chọn ngày</option>
              </select>
            </label>
            {period === "custom" && (
              <>
                <label className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                  Từ ngày
                  <input
                    aria-label="Từ ngày"
                    type="date"
                    value={customFrom}
                    max={customTo}
                    onInput={(event) => {
                      const value = event.currentTarget.value;
                      if (value && value <= customTo) setCustomFrom(value);
                    }}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (value && value <= customTo) setCustomFrom(value);
                    }}
                    className="mt-0.5 block h-9 rounded-lg border border-[#DCE4F0] bg-white px-2 text-xs text-[#31435F] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                </label>
                <label className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                  Đến ngày
                  <input
                    aria-label="Đến ngày"
                    type="date"
                    value={customTo}
                    min={customFrom}
                    max={todayDay}
                    onInput={(event) => {
                      const value = event.currentTarget.value;
                      if (value && value >= customFrom && value <= todayDay)
                        setCustomTo(value);
                    }}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (value && value >= customFrom && value <= todayDay)
                        setCustomTo(value);
                    }}
                    className="mt-0.5 block h-9 rounded-lg border border-[#DCE4F0] bg-white px-2 text-xs text-[#31435F] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                </label>
              </>
            )}
            <button
              type="button"
              onClick={syncTikTok}
              disabled={loading || syncing || !data.tiktok?.accounts.length}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DDE5F1] bg-white px-2.5 text-xs font-semibold text-[#52627A] transition hover:border-[#B9C9E1] hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-white/5 sm:w-[156px]"
            >
              <RefreshIcon
                className={`h-3.5 w-3.5 shrink-0 ${syncing ? "animate-spin" : ""}`}
              />
              {syncing ? "Đang đồng bộ…" : "Đồng bộ TikTok"}
            </button>
            <button
              type="button"
              onClick={exportExcel}
              disabled={loading || filteredContent.length === 0}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold text-white shadow-[0_6px_14px_rgba(37,99,235,0.16)] transition hover:bg-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-40 sm:w-[126px]"
            >
              <DownloadIcon className="h-3.5 w-3.5 shrink-0" />{" "}
              {t("exportExcel")}
            </button>
          </div>
        </header>

        {syncNotice && (
          <p
            role="status"
            className="mb-3 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300"
          >
            {syncNotice}
          </p>
        )}

        <section
          aria-label="Chỉ số tổng quan"
          className="dashboard-stagger grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
        >
          {filters.platform === "Facebook" ? (
            <>
              <MetricCard
                label="Fanpage"
                value={
                  loading
                    ? "…"
                    : formatNumber(
                        new Set(filteredContent.map((item) => item.accountId))
                          .size,
                      )
                }
                detail="Có bài viết trong kỳ"
                icon={<CalendarIcon className="h-6 w-6" />}
                tone="blue"
              />
              <MetricCard
                label="Bài viết"
                value={loading ? "…" : formatNumber(report.facebookPostCount)}
                detail="Trong khoảng thời gian đã chọn"
                icon={<CalendarIcon className="h-6 w-6" />}
                tone="violet"
              />
              <MetricCard
                label="Bình luận"
                value={loading ? "…" : formatNumber(report.comments)}
                detail="Trên bài viết phù hợp"
                icon={<CommentIcon className="h-6 w-6" />}
                tone="amber"
              />
              <MetricCard
                label="Chia sẻ"
                value={loading ? "…" : formatNumber(report.shares)}
                detail="Trên bài viết phù hợp"
                icon={<ShareIcon className="h-6 w-6" />}
                tone="pink"
              />
              <MetricCard
                label="Inbox hoạt động"
                value={loading ? "…" : formatNumber(report.inboxCount ?? 0)}
                detail="Hội thoại trong kỳ"
                icon={<InboxIcon className="h-6 w-6" />}
                tone="emerald"
              />
            </>
          ) : (
            <>
              <MetricCard
                label="Tài khoản TikTok"
                value={
                  loading
                    ? "…"
                    : !includeTikTok
                      ? "—"
                      : formatNumber(report.accountCount)
                }
                detail="Đang quản lý"
                icon={<TikTokIcon className="h-6 w-6" />}
                tone="blue"
              />
              <MetricCard
                label="Video trong kỳ"
                value={
                  loading
                    ? "…"
                    : !includeTikTok
                      ? "—"
                      : formatNumber(report.tiktokVideoCount)
                }
                detail="Trong kỳ đã chọn"
                icon={<CalendarIcon className="h-6 w-6" />}
                tone="violet"
              />
              <MetricCard
                label="Lượt xem video"
                value={
                  loading
                    ? "…"
                    : !includeTikTok
                      ? "—"
                      : formatNumber(report.views)
                }
                detail="Tổng lượt xem hiện tại trong kỳ"
                icon={<PlayIcon className="h-6 w-6" />}
                tone="amber"
              />
              <MetricCard
                label="Tổng tương tác"
                value={loading ? "…" : formatNumber(report.interactions)}
                detail="Thích · bình luận · chia sẻ"
                icon={<LikeIcon className="h-6 w-6" />}
                tone="pink"
              />
              <MetricCard
                label="Bình luận"
                value={loading ? "…" : formatNumber(report.comments)}
                detail="Tổng bình luận hiện tại trong kỳ"
                icon={<CommentIcon className="h-6 w-6" />}
                tone="violet"
              />
              <MetricCard
                label="Follower TikTok"
                value={
                  loading
                    ? "…"
                    : !includeTikTok || !report.statsAccountCount
                      ? "—"
                      : formatNumber(report.followers)
                }
                detail={
                  report.followerGrowth === null
                    ? "Hiện tại · chờ thêm snapshot tăng trưởng"
                    : `${report.followerGrowth >= 0 ? "+" : ""}${formatNumber(report.followerGrowth)} so với đầu kỳ`
                }
                icon={<TikTokIcon className="h-6 w-6" />}
                tone="emerald"
              />
            </>
          )}
        </section>

        <ReportTrendWidgets
          content={filteredContent}
          connectedTikTokAccounts={reportTikTokAccounts}
          metricsTimeline={data.tiktok?.metricsTimeline ?? []}
          from={range.from}
          to={range.to}
          loading={loading}
        />

        <ReportFilterPanel
          filters={filters}
          onChange={setFilters}
          accounts={data.tiktok?.accounts ?? []}
          matchingCount={filteredContent.length}
          totalCount={content.length}
          loading={loading}
        />

        <section
          className={`mt-5 grid gap-3 ${includeTikTok && includeFacebook ? "md:grid-cols-3" : includeFacebook ? "md:grid-cols-2" : ""}`}
        >
          {includeTikTok && (
            <SourceBadge
              ok={!data.errors.tiktok}
              label="TikTok · dữ liệu đã đồng bộ"
              detail={
                data.errors.tiktok ||
                `${data.tiktok?.summary.readableAccountCount ?? 0}/${data.tiktok?.summary.accountCount ?? 0} tài khoản đọc được video`
              }
            />
          )}
          {includeFacebook && (
            <SourceBadge
              ok={!data.errors.facebook}
              label="Facebook · dữ liệu đã đồng bộ"
              detail={
                data.errors.facebook ||
                `${facebookPosts.length} bài viết trong kỳ`
              }
            />
          )}
          {includeFacebook && (
            <SourceBadge
              ok={!data.errors.inbox}
              label="Facebook Inbox"
              detail={
                data.errors.inbox ||
                `${activeInbox.length} hội thoại hoạt động trong kỳ`
              }
            />
          )}
        </section>

        {includeTikTok && data.tiktok && (
          <div className="mt-3 space-y-2 text-xs text-[#8492A8] dark:text-slate-400">
            <p>
              Đọc từ database ·{" "}
              {data.tiktok.lastSyncedAt
                ? `Đồng bộ gần nhất: ${new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(data.tiktok.lastSyncedAt))}`
                : "Chưa có dữ liệu đồng bộ. Nhấn Đồng bộ TikTok để lấy dữ liệu lần đầu."}
            </p>
            {data.tiktok.warnings
              .filter(
                (warning) =>
                  filters.accountId === "all" ||
                  warning.openId === filters.accountId,
              )
              .map((warning, index) => (
                <p
                  key={`${warning.openId}-${index}`}
                  className="rounded-xl bg-amber-50 px-3 py-2 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                >
                  {warning.accountName}: {warning.message}
                </p>
              ))}
          </div>
        )}

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.75fr)]">
          <section className="overflow-hidden rounded-2xl border border-[#E4EAF4] bg-white dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                  Top nội dung theo bộ lọc
                </h2>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">
                  {SORT_OPTIONS[filters.sort]} · Hiển thị tối đa 10 nội dung
                </p>
              </div>
              <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                {report.publishedContent} nội dung phù hợp
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="bg-[#F9FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#8B98AB] dark:bg-slate-900/60 dark:text-slate-500">
                  <tr>
                    <th className="px-5 py-3">#</th>
                    <th className="px-3 py-3">Nội dung</th>
                    <th className="px-3 py-3">Ngày đăng</th>
                    <th className="px-3 py-3 text-right">View</th>
                    <th className="px-3 py-3 text-right">Tương tác</th>
                    <th className="px-3 py-3 text-right">ER</th>
                    <th className="px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                  {filteredContent.slice(0, 10).map((item, index) => (
                    <tr
                      key={item.id}
                      className="text-sm hover:bg-[#FAFBFD] dark:hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-4 font-bold text-[#9AA6B8]">
                        {index + 1}
                      </td>
                      <td className="max-w-[360px] px-3 py-4">
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.platform === "TikTok" ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"}`}
                          >
                            {item.platform === "TikTok" ? (
                              <TikTokIcon className="h-4 w-4" />
                            ) : (
                              <span className="text-sm font-black">f</span>
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-[#263956] dark:text-slate-200">
                              {item.title}
                            </span>
                            <span className="mt-1 block truncate text-xs text-[#8794A9] dark:text-slate-500">
                              {item.channel} · {item.platform}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-xs text-[#6E7D94] dark:text-slate-400">
                        {formatDate(item.publishedAt)}
                      </td>
                      <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">
                        {item.views === undefined
                          ? "—"
                          : formatNumber(item.views)}
                      </td>
                      <td className="px-3 py-4 text-right font-semibold text-[#34465F] dark:text-slate-300">
                        {formatNumber(item.interactions)}
                      </td>
                      <td className="px-3 py-4 text-right text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {item.engagementRate === undefined
                          ? "—"
                          : `${item.engagementRate.toFixed(2)}%`}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Mở nội dung"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#7B8AA1] hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
                          >
                            <ExternalLinkIcon className="h-4 w-4" />
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                  {!loading && filteredContent.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-12 text-center text-sm text-[#8794A9]"
                      >
                        Không có nội dung phù hợp. Hãy thử đổi kỳ báo cáo hoặc
                        xóa bộ lọc.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredContent.length > 10 && (
              <p className="border-t border-[#EDF1F7] px-5 py-3 text-xs text-[#8492A8] dark:border-slate-800 dark:text-slate-500">
                Xuất Excel để xem toàn bộ {filteredContent.length} nội dung khớp
                bộ lọc.
              </p>
            )}
          </section>

          <div className="space-y-5">
            <section className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                Hiệu suất theo kênh
              </h2>
              <p className="mt-1 text-xs text-[#8492A8] dark:text-slate-500">
                Tương tác của nội dung khớp bộ lọc
              </p>
              <div className="mt-6 space-y-5">
                {[
                  {
                    label: "TikTok",
                    value: report.tiktokInteractions,
                    color: "bg-cyan-500",
                    icon: <TikTokIcon className="h-4 w-4" />,
                  },
                  {
                    label: "Facebook",
                    value: report.facebookInteractions,
                    color: "bg-blue-600",
                    icon: <span className="font-black">f</span>,
                  },
                ].map(
                  (channel) =>
                    (channel.label === "TikTok"
                      ? includeTikTok
                      : includeFacebook) && (
                      <div key={channel.label}>
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2 font-semibold text-[#40516A] dark:text-slate-300">
                            {channel.icon}
                            {channel.label}
                          </span>
                          <span className="font-bold text-[#17243D] dark:text-white">
                            {formatNumber(channel.value)}
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-[#EEF2F7] dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${channel.color} transition-[width] duration-500`}
                            style={{
                              width: `${Math.max(channel.value > 0 ? 4 : 0, (channel.value / maxChannelInteractions) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ),
                )}
              </div>
              <div className="mt-6 grid grid-cols-3 gap-2 border-t border-[#EDF1F7] pt-5 text-center dark:border-slate-800">
                <div>
                  <LikeIcon className="mx-auto h-4 w-4 text-violet-500" />
                  <p className="mt-1.5 text-sm font-bold">
                    {formatNumber(report.likes)}
                  </p>
                  <p className="text-[10px] text-[#8B98AB]">Thích</p>
                </div>
                <div>
                  <CommentIcon className="mx-auto h-4 w-4 text-blue-500" />
                  <p className="mt-1.5 text-sm font-bold">
                    {formatNumber(report.comments)}
                  </p>
                  <p className="text-[10px] text-[#8B98AB]">Bình luận</p>
                </div>
                <div>
                  <ShareIcon className="mx-auto h-4 w-4 text-emerald-500" />
                  <p className="mt-1.5 text-sm font-bold">
                    {formatNumber(report.shares)}
                  </p>
                  <p className="text-[10px] text-[#8B98AB]">Chia sẻ</p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center gap-2">
                <CalendarIcon className="h-5 w-5 text-[#2563EB]" />
                <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                  Phạm vi báo cáo
                </h2>
              </div>
              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8492A8]">Kỳ dữ liệu</dt>
                  <dd className="font-semibold text-[#34465F] dark:text-slate-300">
                    {rangeLabel}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8492A8]">Nền tảng</dt>
                  <dd className="font-semibold text-[#34465F] dark:text-slate-300">
                    {filters.platform === "all"
                      ? "TikTok & Facebook"
                      : filters.platform}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8492A8]">TikTok account</dt>
                  <dd className="font-semibold text-[#34465F] dark:text-slate-300">
                    {report.accountCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8492A8]">TikTok video phù hợp</dt>
                  <dd className="font-semibold text-[#34465F] dark:text-slate-300">
                    {report.tiktokVideoCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8492A8]">Facebook post phù hợp</dt>
                  <dd className="font-semibold text-[#34465F] dark:text-slate-300">
                    {report.facebookPostCount}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>

        <section className="mt-5 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
              <AlertIcon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#17243D] dark:text-white">
                Chỉ số chưa đủ điều kiện thống kê
              </h2>
              <p className="mt-1 text-xs leading-5 text-[#8492A8] dark:text-slate-500">
                Các chỉ số dưới đây được giữ ở trạng thái chưa khả dụng để
                dashboard không biến dữ liệu thiếu thành số 0.
              </p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {unavailableMetrics.map((metric) => (
              <article
                key={metric.name}
                className="rounded-xl border border-dashed border-[#D9E1ED] bg-[#FAFBFD] p-4 dark:border-slate-700 dark:bg-slate-900/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#34465F] dark:text-slate-300">
                    {metric.name}
                  </h3>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Chưa có dữ liệu
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-[#8794A9] dark:text-slate-500">
                  {metric.reason}
                </p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </DashboardShell>
  );
}
