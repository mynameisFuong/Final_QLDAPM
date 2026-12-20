import type { ComponentType } from "react";
import {
  BarChart3,
  ContactRound,
  LayoutDashboard,
  MessageCircle,
  MessagesSquare,
  TrendingUp,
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

export type WorkspaceNavItem = {
  id: string;
  label: string;
  /// Mục không có href là tính năng chưa triển khai: hiện ra nhưng không bấm được.
  href?: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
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
    { id: "fanpage", label: "Fanpage", href: "/workspace/facebook/pages", icon: PagesIcon },
    { id: "inbox", label: "Inbox", href: "/workspace/facebook/inbox", icon: InboxIcon },
    { id: "posts", label: "Bài viết", href: "/workspace/facebook/posts", icon: PostIcon },
    { id: "bulk-post", label: "Gửi bài hàng loạt", href: "/workspace/facebook/bulk-post", icon: Upload },
    // { id: "comments", label: "Bình luận", icon: CommentIcon },
  ],
  tiktok: [
    {
      id: "reports",
      label: "Báo cáo",
      href: "/workspace/tiktok/reports",
      icon: ReportIcon,
    },
    {
      id: "tiktok-growth",
      label: "So sánh kênh",
      href: "/workspace/tiktok/growth",
      icon: TrendingUp,
    },
    {
      id: "tiktok-videos",
      label: "Video",
      href: "/workspace/tiktok/videos",
      icon: Video,
    },
    {
      id: "tiktok-posts",
      label: "Đăng video",
      href: "/workspace/tiktok/posts",
      icon: Upload,
    },
    {
      id: "tiktok-comments",
      label: "Bình luận",
      href: "/workspace/tiktok/comments",
      icon: MessageCircle,
    },
  ],
  youtube: [
    {
      id: "youtube",
      label: "Báo cáo",
      href: "/workspace/youtube",
      icon: ReportIcon,
    },
    {
      id: "youtube-growth",
      label: "So sánh kênh",
      href: "/workspace/youtube/growth",
      icon: TrendingUp,
    },
    {
      id: "youtube-videos",
      label: "Video",
      href: "/workspace/youtube/videos",
      icon: Video,
    },
    {
      id: "youtube-upload",
      label: "Đăng video",
      href: "/workspace/youtube/upload",
      icon: Upload,
    },
    {
      id: "youtube-comments",
      label: "Bình luận",
      href: "/workspace/youtube/comments",
      icon: MessageCircle,
    },
  ],
  zalo: ZALO_WORKSPACE_ROUTES.map((item) => ({
    ...item,
    icon: zaloNavigationIcons[item.id],
  })),
} as const satisfies Record<WorkspacePlatform, readonly WorkspaceNavItem[]>;

export type WorkspaceNavId =
  | (typeof workspaceNav)[WorkspacePlatform][number]["id"]
  | "admins"
  | "install-workspace"
  | "page-access"
  | "youtube-settings"
  | "youtube-guide";
