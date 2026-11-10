import type { ExcelSheet } from "@/lib/excel-export";
import {
  DURATION_RANGES,
  QUICK_FILTER_OPTIONS,
  SORT_OPTIONS,
  SYNC_STATUS_OPTIONS,
  VIEW_RANGES,
  type ReportFilters,
  type TopContent,
} from "./report-filters";

type Owner = { id: string; username: string; email?: string } | null;

export type MarketingAccount = {
  openId: string;
  displayName: string;
  scopes: string[];
  connectedAt?: string;
  lastSyncedAt?: string | null;
  lastSyncStatus?: string;
  lastSyncError?: string | null;
  admin?: Owner;
};

export type MarketingAccountStat = {
  openId: string;
  accountName: string;
  admin?: Owner;
  followerCount: number;
  followingCount: number;
  likesCount: number;
  videoCount: number;
  growth: { change: number; baselineAt?: string; currentAt?: string } | null;
};

export type OrganizationReportContext = {
  organization?: { id: string; name: string; createdAt?: string };
  members?: Array<{
    userId: string;
    username: string | null;
    email: string | null;
    role: string;
    systemRole: string;
    joinedAt: string;
  }>;
} | null;

export type MarketingReportSummary = {
  views: number;
  followers: number;
  followerGrowth: number | null;
  accountCount: number;
  interactions: number;
  engagementRate: number | null;
  inboxCount: number | null;
  unreadInbox: number;
  likes: number;
  comments: number;
  shares: number;
  tiktokVideoCount: number;
  facebookPostCount: number;
  publishedContent: number;
};

type BuildMarketingWorkbookInput = {
  organization: OrganizationReportContext;
  currentUser: { username: string; role: string } | null;
  selectedAdminLabel: string;
  range: { from: string; to: string };
  filters: ReportFilters;
  summary: MarketingReportSummary;
  content: TopContent[];
  accounts: MarketingAccount[];
  accountStats: MarketingAccountStat[];
  warnings: Array<{ openId?: string; accountName: string; admin?: Owner; message: string }>;
  exportedAt?: Date;
};

function asDate(value?: string | null): Date | "" {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date;
}

function percent(value?: number | null): number | "" {
  return value === null || value === undefined ? "" : Number(value.toFixed(4));
}

function adminName(owner?: Owner): string {
  return owner?.username ?? "Chưa xác định";
}

function appliedFilters(filters: ReportFilters) {
  return [
    `Nền tảng: ${filters.platform === "all" ? "Tất cả" : filters.platform}`,
    `Tài khoản: ${filters.accountId === "all" ? "Tất cả" : filters.accountId}`,
    `Lượt xem: ${VIEW_RANGES[filters.viewRange].label}`,
    `Tương tác tối thiểu: ${filters.minInteractions || "Không"}`,
    `Bình luận tối thiểu: ${filters.minComments || "Không"}`,
    `Chia sẻ tối thiểu: ${filters.minShares || "Không"}`,
    `ER tối thiểu: ${filters.minEngagement ? `${filters.minEngagement}%` : "Không"}`,
    `Thời lượng: ${DURATION_RANGES[filters.durationRange].label}`,
    `Đồng bộ: ${SYNC_STATUS_OPTIONS[filters.syncStatus]}`,
    `Lọc nhanh: ${QUICK_FILTER_OPTIONS[filters.quickFilter]}`,
    `Tìm kiếm: ${filters.search || "Không"}`,
    `Sắp xếp: ${SORT_OPTIONS[filters.sort]}`,
  ].join("; ");
}

export function buildMarketingWorkbook(input: BuildMarketingWorkbookInput): ExcelSheet[] {
  const exportedAt = input.exportedAt ?? new Date();
  const statsByAccount = new Map(input.accountStats.map((stat) => [stat.openId, stat]));
  const adminRows = new Map<string, {
    username: string;
    email: string;
    accounts: Set<string>;
    videos: number;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    followers: number;
    followerGrowth: number | null;
    hasFollowerStats: boolean;
  }>();

  const ensureAdmin = (owner?: Owner) => {
    const key = owner?.id ?? "unknown";
    if (!adminRows.has(key)) {
      adminRows.set(key, {
        username: adminName(owner), email: owner?.email ?? "", accounts: new Set(),
        videos: 0, views: 0, likes: 0, comments: 0, shares: 0, followers: 0, followerGrowth: 0,
        hasFollowerStats: false,
      });
    }
    return adminRows.get(key)!;
  };

  for (const account of input.accounts) ensureAdmin(account.admin).accounts.add(account.openId);
  for (const stat of input.accountStats) {
    const row = ensureAdmin(stat.admin);
    row.accounts.add(stat.openId);
    row.followers += stat.followerCount;
    row.hasFollowerStats = true;
    row.followerGrowth = row.followerGrowth === null || !stat.growth
      ? null
      : row.followerGrowth + stat.growth.change;
  }
  for (const item of input.content.filter((row) => row.platform === "TikTok")) {
    const row = ensureAdmin(item.admin);
    row.accounts.add(item.accountId);
    row.videos += 1;
    row.views += item.views ?? 0;
    row.likes += item.likes;
    row.comments += item.comments;
    row.shares += item.shares;
  }

  const overview = [
    { "Hạng mục": "BÁO CÁO MARKETING MARTECH100", "Giá trị": "", "Ghi chú": "" },
    { "Hạng mục": "Tổ chức", "Giá trị": input.organization?.organization?.name ?? "Chưa thuộc tổ chức", "Ghi chú": input.organization?.organization?.id ?? "" },
    { "Hạng mục": "Phạm vi admin", "Giá trị": input.selectedAdminLabel, "Ghi chú": input.currentUser?.role === "admin" ? "Theo quyền Admin" : "Dữ liệu của tài khoản hiện tại" },
    { "Hạng mục": "Kỳ báo cáo", "Giá trị": `${input.range.from} đến ${input.range.to}`, "Ghi chú": "Múi giờ Asia/Ho_Chi_Minh" },
    { "Hạng mục": "Người xuất", "Giá trị": input.currentUser?.username ?? "", "Ghi chú": input.currentUser?.role ?? "" },
    { "Hạng mục": "Thời điểm xuất", "Giá trị": exportedAt, "Ghi chú": "" },
    { "Hạng mục": "Bộ lọc", "Giá trị": appliedFilters(input.filters), "Ghi chú": "Chỉ nội dung khớp bộ lọc được đưa vào số liệu và sheet Nội dung" },
    { "Hạng mục": "Nguồn dữ liệu", "Giá trị": "TikTok Display API / Facebook Graph API", "Ghi chú": "Số liệu tại lần đồng bộ gần nhất" },
    { "Hạng mục": "Tài khoản TikTok", "Giá trị": input.summary.accountCount, "Ghi chú": "Tài khoản trong phạm vi báo cáo" },
    { "Hạng mục": "Video TikTok", "Giá trị": input.summary.tiktokVideoCount, "Ghi chú": "Theo ngày đăng trong kỳ" },
    { "Hạng mục": "Bài viết Facebook", "Giá trị": input.summary.facebookPostCount, "Ghi chú": "Theo ngày đăng trong kỳ" },
    { "Hạng mục": "Tổng nội dung", "Giá trị": input.summary.publishedContent, "Ghi chú": "Sau khi áp dụng bộ lọc" },
    { "Hạng mục": "Lượt xem TikTok", "Giá trị": input.summary.views, "Ghi chú": "Số hiện tại của video trong kỳ" },
    { "Hạng mục": "Lượt thích", "Giá trị": input.summary.likes, "Ghi chú": "TikTok và Facebook theo bộ lọc" },
    { "Hạng mục": "Bình luận", "Giá trị": input.summary.comments, "Ghi chú": "TikTok và Facebook theo bộ lọc" },
    { "Hạng mục": "Chia sẻ", "Giá trị": input.summary.shares, "Ghi chú": "TikTok và Facebook theo bộ lọc" },
    { "Hạng mục": "Tổng tương tác", "Giá trị": input.summary.interactions, "Ghi chú": "Thích + bình luận + chia sẻ" },
    { "Hạng mục": "ER TikTok (%)", "Giá trị": percent(input.summary.engagementRate), "Ghi chú": "Tổng tương tác TikTok / tổng lượt xem × 100" },
    { "Hạng mục": "Người theo dõi TikTok", "Giá trị": input.summary.followers, "Ghi chú": "Tổng tại lần đồng bộ gần nhất" },
    { "Hạng mục": "Tăng trưởng follower", "Giá trị": input.summary.followerGrowth ?? "Chưa đủ dữ liệu", "Ghi chú": "So với snapshot đầu kỳ; chỉ có khi đủ dữ liệu" },
    { "Hạng mục": "Hội thoại Facebook hoạt động", "Giá trị": input.summary.inboxCount ?? "Không áp dụng", "Ghi chú": "Hội thoại cập nhật trong kỳ" },
    { "Hạng mục": "Hội thoại chưa đọc", "Giá trị": input.summary.inboxCount === null ? "Không áp dụng" : input.summary.unreadInbox, "Ghi chú": "" },
  ];

  const byAdmin = [...adminRows.values()].map((row) => {
    const interactions = row.likes + row.comments + row.shares;
    return {
      "Admin": row.username,
      "Email": row.email,
      "Số tài khoản TikTok": row.accounts.size,
      "Video trong kỳ": row.videos,
      "Lượt xem": row.views,
      "Lượt thích": row.likes,
      "Bình luận": row.comments,
      "Chia sẻ": row.shares,
      "Tổng tương tác": interactions,
      "ER (%)": row.views > 0 ? percent(interactions / row.views * 100) : "",
      "Follower hiện tại": row.followers,
      "Tăng trưởng follower": row.hasFollowerStats && row.followerGrowth !== null
        ? row.followerGrowth
        : "Chưa đủ dữ liệu",
    };
  }).sort((left, right) => right["Tổng tương tác"] - left["Tổng tương tác"]);

  const accountRows = input.accounts.map((account) => {
    const stat = statsByAccount.get(account.openId);
    return {
      "Admin": adminName(account.admin),
      "Tên tài khoản": account.displayName,
      "Open ID": account.openId,
      "Follower": stat?.followerCount ?? "Chưa có quyền",
      "Đang theo dõi": stat?.followingCount ?? "",
      "Tổng lượt thích hồ sơ": stat?.likesCount ?? "",
      "Tổng video hồ sơ": stat?.videoCount ?? "",
      "Tăng trưởng follower": stat?.growth?.change ?? "Chưa đủ dữ liệu",
      "Mốc đầu tăng trưởng": asDate(stat?.growth?.baselineAt),
      "Mốc cuối tăng trưởng": asDate(stat?.growth?.currentAt),
      "Trạng thái đồng bộ": account.lastSyncStatus ?? "",
      "Lỗi gần nhất": account.lastSyncError ?? "",
      "Đồng bộ gần nhất": asDate(account.lastSyncedAt),
      "Ngày kết nối": asDate(account.connectedAt),
      "Quyền TikTok": account.scopes.join(", "),
    };
  });

  const contentRows = input.content.map((item, index) => ({
    "Xếp hạng": index + 1,
    "Nền tảng": item.platform,
    "Admin": item.platform === "TikTok" ? adminName(item.admin) : "",
    "Kênh / tài khoản": item.channel,
    "Nội dung": item.title,
    "Ngày đăng": asDate(item.publishedAt),
    "Thời lượng (giây)": item.durationSeconds ?? "",
    "Trạng thái đồng bộ": item.platform === "TikTok" ? item.syncStatus ?? "" : "",
    "Lượt xem": item.views ?? "",
    "Lượt thích": item.likes,
    "Bình luận": item.comments,
    "Chia sẻ": item.shares,
    "Tổng tương tác": item.interactions,
    "ER (%)": percent(item.engagementRate),
    "URL": item.url ?? "",
  }));

  const memberRows = (input.organization?.members ?? []).map((member) => ({
    "Tên đăng nhập": member.username ?? "",
    "Email": member.email ?? "",
    "Vai trò tổ chức": member.role,
    "Quyền hệ thống": member.systemRole,
    "Ngày tham gia": asDate(member.joinedAt),
    "User ID": member.userId,
  }));

  const warningRows = input.warnings.map((warning) => ({
    "Admin": adminName(warning.admin),
    "Tài khoản": warning.accountName,
    "Open ID": warning.openId ?? "",
    "Cảnh báo": warning.message,
  }));

  return [
    { name: "Tổng quan", rows: overview, autoFilter: false, columnWidths: { "Hạng mục": 29, "Giá trị": 48, "Ghi chú": 64 } },
    { name: "Theo Admin", rows: byAdmin.length ? byAdmin : [{ "Admin": "Không có dữ liệu" }] },
    { name: "Tài khoản TikTok", rows: accountRows.length ? accountRows : [{ "Tên tài khoản": "Không có dữ liệu" }], columnWidths: { "Quyền TikTok": 45, "Lỗi gần nhất": 45 } },
    { name: "Nội dung", rows: contentRows.length ? contentRows : [{ "Nội dung": "Không có dữ liệu khớp bộ lọc" }], columnWidths: { "Nội dung": 55, "URL": 45 } },
    { name: "Thành viên tổ chức", rows: memberRows.length ? memberRows : [{ "Tên đăng nhập": "Không có dữ liệu tổ chức" }] },
    { name: "Cảnh báo", rows: warningRows.length ? warningRows : [{ "Cảnh báo": "Không có cảnh báo đồng bộ" }], columnWidths: { "Cảnh báo": 65 } },
  ];
}
