"use client";

import { apiFetch } from "@/lib/api-client";
import { getToken } from "@/lib/auth-token-store";
import type {
  PlatformOverviewData,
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
type UnifiedConversation = {
  threadType?: "USER" | "GROUP";
  messageCount?: number;
};
type UnifiedConversations = { conversations?: UnifiedConversation[] };
type TikTokAccounts = { accounts?: unknown[] };
type TikTokMarketing = {
  videos?: unknown[];
  summary?: { comments?: number };
};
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

function sumMessageCounts(conversations: UnifiedConversation[]): number {
  return conversations.reduce((total, c) => total + (c.messageCount ?? 0), 0);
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

/** Composes the Platform Hub's live data straight from the backend — no single aggregate endpoint exists yet, so each platform's own module is queried and failures degrade to "disconnected / 0" instead of breaking the page. */
export async function getPlatformsOverview(): Promise<PlatformOverviewData> {
  const [
    connectedPages,
    facebookOverview,
    postsSummary,
    facebookConversations,
    zaloStatus,
    zaloConversations,
    tiktokAccounts,
    tiktokMarketing,
    youtubeChannels,
    unreadNotifications,
  ] = await Promise.all([
    safe(apiFetch<ConnectedPagesCount>("facebook/connected-pages-count")),
    safe(apiFetch<FacebookOverview>("insights/overview")),
    safe(apiFetch<PostsSummary>("insights/pages/posts-summary")),
    safe(apiFetch<UnifiedConversations>("inbox/unified/conversations?source=FACEBOOK")),
    safe(apiFetch<ZaloPersonalStatus>("integrations/zalo-personal")),
    safe(apiFetch<UnifiedConversations>("inbox/unified/conversations?source=ZALO")),
    safe(apiFetch<TikTokAccounts>("tiktok/accounts")),
    safe(apiFetch<TikTokMarketing>("tiktok/marketing?days=365")),
    safe(apiFetch<YouTubeChannels>("youtube/channels")),
    safe(apiFetch<NotificationRow[]>("notifications?onlyUnread=true&limit=100")),
  ]);
  const loginTime = getLoginTime();

  const fanpageCount = connectedPages?.count ?? 0;
  const facebookConversationList = facebookConversations?.conversations ?? [];
  const facebookMessageCount = sumMessageCounts(facebookConversationList);
  const facebookCommentCount = facebookOverview?.totals?.comments ?? 0;

  const zaloConversationList = zaloConversations?.conversations ?? [];
  const zaloMessageCount = sumMessageCounts(zaloConversationList);
  const zaloCustomerCount = zaloConversationList.filter(
    (conversation) => conversation.threadType !== "GROUP",
  ).length;
  const tiktokAccountCount = tiktokAccounts?.accounts?.length ?? 0;
  const tiktokVideoCount = tiktokMarketing?.videos?.length ?? 0;
  const tiktokCommentCount = tiktokMarketing?.summary?.comments ?? 0;
  const youtubeVideoCount = youtubeChannels?.summary?.storedVideoTotal ?? 0;

  const connectionByPlatform = {
    facebook: fanpageCount > 0,
    zalo: zaloStatus?.connected ?? false,
    tiktok: tiktokAccountCount > 0,
    youtube: (youtubeChannels?.summary?.connectedChannelTotal ?? 0) > 0,
    web: false,
  } as const;

  const connectedCount = Object.values(connectionByPlatform).filter(Boolean).length;

  return {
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
