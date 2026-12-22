"use client";

import { apiFetch } from "@/lib/api-client";
import { getToken } from "@/lib/auth-token-store";
import type {
  PlatformOverviewData,
  PlatformId,
  RecentActivityItem,
} from "@/app/platforms/platforms.config";

/** Swallows backend errors (not configured, module disabled, token expired) so one missing integration never breaks the whole hub. */
async function safe<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

/**
 * `/facebook/connected-pages-count` is system-wide — not scoped to the
 * viewing user's own `FacebookConnection`. Facebook connections have no
 * organization link in the backend yet, and a team's pages are normally
 * OAuth'd once by whoever set the integration up, not by every member
 * individually, so a per-user count (like `/me/pages` or
 * `/facebook/available-pages`) reads as 0/disconnected for everyone else on
 * the team even though the pages are genuinely connected.
 */
type ConnectedPagesCount = { count: number };
type FacebookOverview = { totals?: { comments?: number } };
type PostsSummary = { total?: number };
type ZaloPersonalStatus = { connected?: boolean };
type InboxSummary = { messageCount: number; customerCount: number };
type TikTokSummary = { accountCount: number; videoCount: number; comments: number };
type YouTubeChannels = {
  summary?: { connectedChannelTotal?: number; storedVideoTotal?: number };
};
type NotificationRow = {
  type: string;
  title: string;
  body?: string | null;
  createdAt: string;
  data?: { source?: "FACEBOOK" | "ZALO" } | null;
};

const countFormat = new Intl.NumberFormat("vi-VN");

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.round(hours / 24);
  return `${days} ngày trước`;
}

function formatAbsoluteTime(iso: string): string {
  return new Date(iso).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

function base64UrlDecode(segment: string): string {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return window.atob(padded);
}

/** Decodes the stored backend JWT's `iat` claim — "when did this browser log in" — without a network call. */
function getLoginTime(): string | null {
  const token = getToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(token.split(".")[1])) as { iat?: number };
    return typeof payload.iat === "number" ? new Date(payload.iat * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

/**
 * Collapses each unread `INBOX_MESSAGE` notification into a per-source
 * unread count instead of listing one row per conversation — a conversation
 * drops out the moment its notification is marked read (the backend already
 * dedupes to one unread row per conversation; `markRead` on the Facebook/Zalo
 * inbox now also clears that row), so this naturally shrinks as messages get
 * read rather than needing its own "dismiss" logic.
 */
function buildUnreadActivity(
  notifications: NotificationRow[],
  source: "FACEBOOK" | "ZALO",
  platform: "Facebook" | "Zalo",
): RecentActivityItem | null {
  const unread = notifications.filter(
    (notification) =>
      notification.type === "INBOX_MESSAGE" && notification.data?.source === source,
  );
  if (unread.length === 0) return null;

  const mostRecent = unread.reduce((latest, item) =>
    new Date(item.createdAt) > new Date(latest.createdAt) ? item : latest,
  );

  return {
    platform,
    detail: `${unread.length} cuộc trò chuyện chưa đọc`,
    time: formatRelativeTime(mostRecent.createdAt),
    icon: source === "FACEBOOK" ? "facebook" : "zalo",
  };
}

type OverviewResults = {
  connectedPages: ConnectedPagesCount;
  facebookOverview: FacebookOverview;
  postsSummary: PostsSummary;
  facebookConversations: InboxSummary;
  zaloStatus: ZaloPersonalStatus;
  zaloConversations: InboxSummary;
  tiktokSummary: TikTokSummary;
  youtubeChannels: YouTubeChannels;
  unreadNotifications: NotificationRow[];
};
const endpoints: { [K in keyof OverviewResults]: string } = {
  connectedPages: "facebook/connected-pages-count",
  facebookOverview: "insights/hub-summary",
  postsSummary: "insights/pages/posts-summary",
  facebookConversations: "inbox/unified/summary?source=FACEBOOK",
  zaloStatus: "integrations/zalo-personal",
  zaloConversations: "inbox/unified/summary?source=ZALO",
  tiktokSummary: "tiktok/hub-summary",
  youtubeChannels: "youtube/channels",
  unreadNotifications: "notifications?onlyUnread=true&limit=100",
};
type Results = { [K in keyof OverviewResults]?: OverviewResults[K] | null };
const dependencies: Record<PlatformId, (keyof OverviewResults)[]> = {
  facebook: ["connectedPages", "facebookOverview", "facebookConversations"],
  zalo: ["zaloStatus", "zaloConversations"],
  tiktok: ["tiktokSummary"],
  youtube: ["youtubeChannels"],
  web: [],
};

/** Publish as each request finishes: one slow integration never blocks the other cards. */
export async function getPlatformsOverview(
  onUpdate?: (data: PlatformOverviewData) => void,
  signal?: AbortSignal,
): Promise<PlatformOverviewData> {
  const results: Results = {};
  const publish = () => {
    const data = buildOverview(results);
    if (!signal?.aborted) onUpdate?.(data);
    return data;
  };
  publish();
  async function load<K extends keyof OverviewResults>(key: K) {
    const timeout = AbortSignal.timeout(15_000);
    results[key] = await safe(apiFetch<OverviewResults[K]>(endpoints[key], {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }));
    publish();
  }
  await Promise.all((Object.keys(endpoints) as (keyof OverviewResults)[]).map(load));
  return buildOverview(results);
}

function buildOverview(results: Results): PlatformOverviewData {
  const {
    connectedPages, facebookOverview, postsSummary, facebookConversations,
    zaloStatus, zaloConversations, tiktokSummary, youtubeChannels, unreadNotifications,
  } = results;
  const loginTime = getLoginTime();
  const fanpageCount = connectedPages?.count ?? 0;
  const facebookMessageCount = facebookConversations?.messageCount ?? 0;
  const facebookCommentCount = facebookOverview?.totals?.comments ?? 0;
  const zaloMessageCount = zaloConversations?.messageCount ?? 0;
  const zaloCustomerCount = zaloConversations?.customerCount ?? 0;
  const tiktokAccountCount = tiktokSummary?.accountCount ?? 0;
  const tiktokVideoCount = tiktokSummary?.videoCount ?? 0;
  const tiktokCommentCount = tiktokSummary?.comments ?? 0;
  const youtubeVideoCount = youtubeChannels?.summary?.storedVideoTotal ?? 0;

  const connectionByPlatform = {
    facebook: fanpageCount > 0,
    zalo: zaloStatus?.connected ?? false,
    tiktok: tiktokAccountCount > 0,
    youtube: (youtubeChannels?.summary?.connectedChannelTotal ?? 0) > 0,
    web: false,
  } as const;

  const connectedCount = Object.values(connectionByPlatform).filter(Boolean).length;

  const overview: PlatformOverviewData = {
    platforms: {
      facebook: {
        status: connectionByPlatform.facebook ? "connected" : "disconnected",
        stats: [
          { label: "fanpage", value: String(fanpageCount) },
          { label: "tin nhắn", value: String(facebookMessageCount) },
          { label: "bình luận", value: String(facebookCommentCount) },
        ],
      },
      zalo: {
        status: connectionByPlatform.zalo ? "connected" : "disconnected",
        stats: [
          { label: "tin nhắn", value: String(zaloMessageCount) },
          { label: "khách hàng", value: String(zaloCustomerCount) },
        ],
      },
      tiktok: {
        status: connectionByPlatform.tiktok ? "connected" : "disconnected",
        stats: [
          { label: "video", value: String(tiktokVideoCount) },
          { label: "bình luận", value: countFormat.format(tiktokCommentCount) },
        ],
      },
      youtube: {
        status: connectionByPlatform.youtube ? "connected" : "disconnected",
        stats: [
          { label: "video", value: String(youtubeVideoCount) },
          { label: "bình luận", value: "0" },
        ],
      },
      web: {
        status: "disconnected",
        stats: [
          { label: "form", value: "0" },
          { label: "khách hàng", value: "0" },
        ],
      },
    },
    systemOverview: [
      { label: "Tổng kênh kết nối", value: `${connectedCount} / 5`, tone: "blue" },
      { label: "Tổng bài viết", value: String(postsSummary?.total ?? 0), tone: "purple" },
      {
        label: "Tổng tin nhắn",
        value: String(facebookMessageCount + zaloMessageCount),
        tone: "cyan",
      },
      {
        label: "Tổng bình luận",
        value: countFormat.format(facebookCommentCount + tiktokCommentCount),
        tone: "amber",
      },
    ],
    recentActivity: buildRecentActivity(unreadNotifications ?? [], loginTime),
  };
  for (const id of Object.keys(dependencies) as PlatformId[]) {
    const keys = dependencies[id];
    if (keys.some((key) => results[key] === undefined)) {
      delete overview.platforms[id];
    } else if (keys.some((key) => results[key] === null)) {
      const platform = overview.platforms[id]!;
      platform.status = "unavailable";
      platform.stats = platform.stats.map((stat) => ({ ...stat, value: "—" }));
    }
  }
  // Keep "—" only while requests are still in flight; once settled, display consistent "0" totals.
  const totalDependencies: (keyof OverviewResults)[][] = [
    ["connectedPages", "zaloStatus", "tiktokSummary", "youtubeChannels"],
    ["postsSummary"],
    ["facebookConversations", "zaloConversations"],
    ["facebookOverview", "tiktokSummary"],
  ];
  overview.systemOverview = overview.systemOverview.map((item, index) => ({
    ...item,
    value: totalDependencies[index].some((key) => results[key] === undefined) ? "—" : item.value,
  }));
  return overview;
}

function buildRecentActivity(
  unreadNotifications: NotificationRow[],
  loginTime: string | null,
): RecentActivityItem[] {
  const items: RecentActivityItem[] = [];

  if (loginTime) {
    items.push({
      platform: "Đăng nhập",
      detail: `Đăng nhập lúc ${formatAbsoluteTime(loginTime)}`,
      time: formatRelativeTime(loginTime),
      icon: "channels",
    });
  }

  const facebookUnread = buildUnreadActivity(unreadNotifications, "FACEBOOK", "Facebook");
  if (facebookUnread) items.push(facebookUnread);

  const zaloUnread = buildUnreadActivity(unreadNotifications, "ZALO", "Zalo");
  if (zaloUnread) items.push(zaloUnread);

  return items;
}
