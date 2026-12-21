import type { ComponentType } from "react";
import {
  BarChart3,
  BookOpen,
  ContactRound,
  LayoutDashboard,
  MessagesSquare,
  Upload,
  Video,
} from "lucide-react";
import {
  HomeIcon,
  InboxIcon,
  PagesIcon,
  PostIcon,
  ReportIcon,
} from "@/app/workspace/components/icons";
import {
  ZALO_WORKSPACE_ROUTES,
  type ZaloWorkspaceNavId,
} from "@/app/workspace/zalo/zalo-workspace-routes";

export type WorkspacePlatform =
  | "omnichannel"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "zalo";

export type WorkspaceNavChild = {
  id: string;
  label: string;
  href: string;
  exact?: boolean;
  matchPrefixes?: readonly string[];
};

export type WorkspaceNavItem = {
  id: string;
  label: string;
  /// Mục không có href là tính năng chưa triển khai: hiện ra nhưng không bấm được.
  href?: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  children?: readonly WorkspaceNavChild[];
};

const zaloNavigationIcons: Record<
  ZaloWorkspaceNavId,
  WorkspaceNavItem["icon"]
> = {
  overview: LayoutDashboard,
  "zalo-inbox": MessagesSquare,
  "bulk-messaging": Upload,
  contacts: ContactRound,
  dashboard: BarChart3,
};

const zaloNavigationChildren: Partial<
  Record<ZaloWorkspaceNavId, readonly WorkspaceNavChild[]>
> = {
  "bulk-messaging": [
    { id: "bulk-create", label: "Tạo chiến dịch", href: "/workspace/zalo/bulk-messaging", exact: true },
    {
      id: "bulk-history",
      label: "Lịch sử chiến dịch",
      href: "/workspace/zalo/bulk-messaging/history",
      matchPrefixes: ["/workspace/zalo/bulk-messaging/history"],
    },
  ],
  contacts: [
    { id: "contacts-friends", label: "Bạn bè Zalo", href: "/workspace/zalo/contacts", exact: true },
    {
      id: "contacts-customers",
      label: "Khách hàng Zalo",
      href: "/workspace/zalo/customers",
      matchPrefixes: ["/workspace/zalo/customers"],
    },
  ],
};

/// Mỗi workspace có thanh điều hướng riêng — chuyển kênh đi qua PlatformSwitcher
/// hoặc Platform Hub (/platforms), không nhồi mọi kênh vào cùng một sidebar.
export const workspaceNav = {
  omnichannel: [
    {
      id: "omnichannel-inbox",
      label: "Hộp thư hợp nhất",
      href: "/omnichannel",
      icon: InboxIcon,
    },
    {
      id: "omnichannel-posts",
      label: "Bài viết đa kênh",
      href: "/omnichannel/posts",
      icon: PostIcon,
      children: [
        { id: "omnichannel-feed", label: "Quản lý nội dung", href: "/omnichannel/posts", exact: true },
        {
          id: "omnichannel-compose",
          label: "Đăng đa kênh",
          href: "/omnichannel/posts?tab=compose",
          exact: true,
        },
      ],
    },
    {
      id: "omnichannel-reports",
      label: "Báo cáo đa kênh",
      href: "/omnichannel/reports",
      icon: ReportIcon,
    },
  ],
  facebook: [
    // "/" redirects to the Platform Hub; the Facebook overview lives here.
    {
      id: "overview",
      label: "Tổng quan",
      href: "/workspace/facebook",
      icon: HomeIcon,
    },
    {
      id: "fanpage",
      label: "Fanpage",
      href: "/workspace/facebook/pages",
      icon: PagesIcon,
      children: [
        { id: "fanpage-list", label: "Danh sách Fanpage", href: "/workspace/facebook/pages", exact: true },
        {
          id: "fanpage-performance",
          label: "Hiệu suất Fanpage",
          href: "/workspace/facebook/pages/performance",
          matchPrefixes: ["/workspace/facebook/pages/performance"],
        },
        {
          id: "fanpage-tokens",
          label: "Token Fanpage",
          href: "/workspace/facebook/pages/tokens",
          matchPrefixes: ["/workspace/facebook/pages/tokens"],
        },
      ],
    },
    { id: "inbox", label: "Tin nhắn", href: "/workspace/facebook/inbox", icon: InboxIcon },
    {
      id: "posts",
      label: "Bài viết",
      href: "/workspace/facebook/posts",
      icon: PostIcon,
      children: [
        { id: "posts-list", label: "Danh sách bài viết", href: "/workspace/facebook/posts", exact: true },
        {
          id: "posts-performance",
          label: "Hiệu suất bài viết",
          href: "/workspace/facebook/posts/performance",
          matchPrefixes: ["/workspace/facebook/posts/performance"],
        },
        {
          id: "bulk-post",
          label: "Gửi bài hàng loạt",
          href: "/workspace/facebook/bulk-post",
          matchPrefixes: ["/workspace/facebook/bulk-post"],
        },
      ],
    },
    // { id: "comments", label: "Bình luận", icon: CommentIcon },
  ],
  tiktok: [
    {
      id: "reports",
      label: "Báo cáo",
      href: "/workspace/tiktok/reports",
      icon: ReportIcon,
      children: [
        { id: "tiktok-reports-overview", label: "Tổng quan", href: "/workspace/tiktok/reports", exact: true },
        {
          id: "tiktok-growth",
          label: "So sánh kênh",
          href: "/workspace/tiktok/growth",
          matchPrefixes: ["/workspace/tiktok/growth"],
        },
      ],
    },
    {
      id: "tiktok-videos",
      label: "Video",
      href: "/workspace/tiktok/videos",
      icon: Video,
      children: [
        { id: "tiktok-videos-list", label: "Thư viện video", href: "/workspace/tiktok/videos", exact: true },
        {
          id: "tiktok-posts",
          label: "Đăng video",
          href: "/workspace/tiktok/posts",
          matchPrefixes: ["/workspace/tiktok/posts"],
        },
        {
          id: "tiktok-comments",
          label: "Bình luận",
          href: "/workspace/tiktok/comments",
          matchPrefixes: ["/workspace/tiktok/comments"],
        },
      ],
    },
  ],
  youtube: [
    {
      id: "youtube",
      label: "Báo cáo",
      href: "/workspace/youtube",
      icon: ReportIcon,
      children: [
        { id: "youtube-reports-overview", label: "Tổng quan", href: "/workspace/youtube", exact: true },
        {
          id: "youtube-growth",
          label: "So sánh kênh",
          href: "/workspace/youtube/growth",
          matchPrefixes: ["/workspace/youtube/growth"],
        },
      ],
    },
    {
      id: "youtube-videos",
      label: "Video",
      href: "/workspace/youtube/videos",
      icon: Video,
      children: [
        { id: "youtube-videos-list", label: "Thư viện video", href: "/workspace/youtube/videos", exact: true },
        {
          id: "youtube-upload",
          label: "Đăng video",
          href: "/workspace/youtube/upload",
          matchPrefixes: ["/workspace/youtube/upload"],
        },
        {
          id: "youtube-comments",
          label: "Bình luận",
          href: "/workspace/youtube/comments",
          matchPrefixes: ["/workspace/youtube/comments"],
        },
      ],
    },
    {
      id: "youtube-guide",
      label: "Hướng dẫn kết nối",
      href: "/workspace/youtube/guide",
      icon: BookOpen,
    },
  ],
  zalo: ZALO_WORKSPACE_ROUTES.map((item) => ({
    ...item,
    icon: zaloNavigationIcons[item.id],
    children: zaloNavigationChildren[item.id],
  })),
} as const satisfies Record<WorkspacePlatform, readonly WorkspaceNavItem[]>;

// Keep unused icon imports cleanly avoided — referenced only if needed by callers
export type WorkspaceNavId =
  | (typeof workspaceNav)[WorkspacePlatform][number]["id"]
  | "bulk-post"
  | "tiktok-growth"
  | "tiktok-posts"
  | "tiktok-comments"
  | "youtube-growth"
  | "youtube-upload"
  | "youtube-comments"
  | "admins"
  | "install-workspace"
  | "page-access"
  | "youtube-settings"
  | "youtube-guide";
