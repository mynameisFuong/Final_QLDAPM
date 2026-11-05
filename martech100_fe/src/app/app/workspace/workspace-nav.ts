import type { ComponentType } from "react";
import {
  BarChart3,
  BookOpen,
  ContactRound,
  LayoutDashboard,
  MessageCircle,
  MessagesSquare,
  Upload,
  UserCog,
  Video,
  Link2,
  Settings,
} from "lucide-react";
import {
  HomeIcon,
  InboxIcon,
  PagesIcon,
  PostIcon,
  ReportIcon,
  SettingsIcon,
  TikTokIcon,
} from "@/app/workspace/components/icons";
import {
  ZALO_WORKSPACE_ROUTES,
  type ZaloWorkspaceNavId,
} from "@/app/workspace/zalo/zalo-workspace-routes";

export type WorkspacePlatform = "facebook" | "tiktok" | "youtube" | "zalo";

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
  integrations: UserCog,
};

/// Mỗi workspace có thanh điều hướng riêng — chuyển kênh đi qua PlatformSwitcher
/// hoặc Platform Hub (/platforms), không nhồi mọi kênh vào cùng một sidebar.
export const workspaceNav = {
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
    {
      id: "settings",
      label: "Cài đặt",
      href: "/workspace/facebook/settings",
      icon: SettingsIcon,
    },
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
      label: "So sánh tài khoản",
      href: "/workspace/tiktok/growth",
      icon: BarChart3,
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
      icon: PostIcon,
    },
    {
      id: "tiktok",
      label: "Tài khoản",
      href: "/workspace/tiktok/accounts",
      icon: TikTokIcon,
    },
  ],
  youtube: [
    {
      id: "youtube",
      label: "Tổng quan",
      href: "/workspace/youtube",
      icon: BarChart3,
    },
    {
      id: "youtube-videos",
      label: "Video",
      href: "/workspace/youtube/videos",
      icon: Video,
    },
    {
      id: "youtube-upload",
      label: "Upload video",
      href: "/workspace/youtube/upload",
      icon: Upload,
    },
    {
      id: "youtube-comments",
      label: "Bình luận",
      href: "/workspace/youtube/comments",
      icon: MessageCircle,
    },
    {
      id: "youtube-connections",
      label: "Kết nối",
      href: "/workspace/youtube/connections",
      icon: Link2,
    },
    {
      id: "youtube-settings",
      label: "Cài đặt",
      href: "/workspace/youtube/settings",
      icon: Settings,
    },
    {
      id: "youtube-guide",
      label: "Hướng dẫn",
      href: "/workspace/youtube/guide",
      icon: BookOpen,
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
  | "page-access";
