export const ZALO_WORKSPACE_ROUTES = [
  { id: "overview", label: "Tổng quan", href: "/workspace/zalo/overview" },
  { id: "zalo-inbox", label: "Tin nhắn", href: "/workspace/zalo" },
  { id: "bulk-messaging", label: "Gửi tin nhắn hàng loạt", href: "/workspace/zalo/bulk-messaging" },
  { id: "contacts", label: "Danh bạ", href: "/workspace/zalo/contacts" },
  { id: "dashboard", label: "Báo cáo", href: "/workspace/zalo/dashboard" },
  {
    id: "integrations",
    label: "Quản lý tài khoản",
    href: "/workspace/zalo/integrations",
  },
] as const;

export type ZaloWorkspaceNavId = (typeof ZALO_WORKSPACE_ROUTES)[number]["id"];

