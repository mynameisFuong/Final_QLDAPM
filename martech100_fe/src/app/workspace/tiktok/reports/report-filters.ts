export type TopContent = {
  id: string;
  platform: "TikTok" | "Facebook";
  accountId: string;
  channel: string;
  title: string;
  searchText?: string;
  publishedAt?: string;
  views?: number;
  likes: number;
  comments: number;
  shares: number;
  interactions: number;
  engagementRate?: number;
  durationSeconds?: number;
  syncStatus?: string;
  url?: string;
  admin?: { id: string; username: string; email?: string } | null;
};

export const VIEW_RANGES = {
  all: { label: "Tất cả lượt xem", min: 0, max: Infinity },
  under1k: { label: "Dưới 1.000", min: 0, max: 1_000 },
  "1k-10k": { label: "1.000 – dưới 10.000", min: 1_000, max: 10_000 },
  "10k-100k": { label: "10.000 – dưới 100.000", min: 10_000, max: 100_000 },
  "100k-1m": { label: "100.000 – dưới 1 triệu", min: 100_000, max: 1_000_000 },
  over1m: { label: "Từ 1 triệu trở lên", min: 1_000_000, max: Infinity },
};

export const SORT_OPTIONS = {
  interactions: "Tương tác cao nhất",
  views: "Lượt xem cao nhất",
  engagement: "ER cao nhất",
  recent: "Mới đăng nhất",
  comments: "Bình luận nhiều nhất",
  shares: "Chia sẻ nhiều nhất",
};

export const DURATION_RANGES = {
  all: { label: "Tất cả thời lượng", min: 0, max: Infinity },
  under15: { label: "Dưới 15 giây", min: 0, max: 15 },
  "15-30": { label: "15 – dưới 30 giây", min: 15, max: 30 },
  "30-60": { label: "30 – dưới 60 giây", min: 30, max: 60 },
  over60: { label: "Từ 60 giây", min: 60, max: Infinity },
};

export const SYNC_STATUS_OPTIONS = {
  all: "Tất cả trạng thái",
  SUCCESS: "Đồng bộ đầy đủ",
  PARTIAL: "Đồng bộ một phần",
  FAILED: "Đồng bộ lỗi",
  NEVER: "Chưa đồng bộ",
};

export const QUICK_FILTER_OPTIONS = {
  all: "Không áp dụng",
  discussed: "Có bình luận",
  shared: "Có chia sẻ",
  noInteractions: "Chưa có tương tác",
  syncAttention: "Dữ liệu cần kiểm tra",
};

export type ReportFilters = {
  platform: "all" | TopContent["platform"];
  accountId: string;
  viewRange: keyof typeof VIEW_RANGES;
  minInteractions: string;
  minComments: string;
  minShares: string;
  minEngagement: string;
  durationRange: keyof typeof DURATION_RANGES;
  syncStatus: keyof typeof SYNC_STATUS_OPTIONS;
  quickFilter: keyof typeof QUICK_FILTER_OPTIONS;
  search: string;
  sort: keyof typeof SORT_OPTIONS;
};

export const DEFAULT_FILTERS: ReportFilters = {
  platform: "all",
  accountId: "all",
  viewRange: "all",
  minInteractions: "",
  minComments: "",
  minShares: "",
  minEngagement: "",
  durationRange: "all",
  syncStatus: "all",
  quickFilter: "all",
  search: "",
  sort: "interactions",
};

export function changePlatform(filters: ReportFilters, platform: ReportFilters["platform"]): ReportFilters {
  return {
    ...filters,
    platform,
    accountId: "all",
    viewRange: "all",
    minEngagement: "",
    durationRange: "all",
    syncStatus: "all",
    quickFilter: filters.quickFilter === "syncAttention" ? "all" : filters.quickFilter,
    sort: platform !== "TikTok" && (filters.sort === "views" || filters.sort === "engagement")
      ? "interactions"
      : filters.sort,
  };
}

function normalizeSearch(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d");
}

function minimum(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function sortValue(item: TopContent, sort: ReportFilters["sort"]) {
  switch (sort) {
    case "views": return item.views ?? -Infinity;
    case "engagement": return item.engagementRate ?? -Infinity;
    case "recent": return item.publishedAt ? Date.parse(item.publishedAt) || 0 : 0;
    case "comments": return item.comments;
    case "shares": return item.shares;
    default: return item.interactions;
  }
}

export function filterReportContent(content: TopContent[], filters: ReportFilters): TopContent[] {
  const needle = normalizeSearch(filters.search.trim());
  const minInteractions = minimum(filters.minInteractions);
  const minComments = minimum(filters.minComments);
  const minShares = minimum(filters.minShares);
  const minEngagement = minimum(filters.minEngagement);
  const range = VIEW_RANGES[filters.viewRange];
  const duration = DURATION_RANGES[filters.durationRange];

  return content.filter((item) => {
    if (filters.platform !== "all" && item.platform !== filters.platform) return false;
    if (filters.platform === "TikTok") {
      if (filters.accountId !== "all" && item.accountId !== filters.accountId) return false;
      if (filters.viewRange !== "all" && (item.views === undefined || item.views < range.min || item.views >= range.max)) return false;
      if (minEngagement !== null && (item.engagementRate === undefined || item.engagementRate < minEngagement)) return false;
      if (filters.durationRange !== "all" && (item.durationSeconds === undefined || item.durationSeconds < duration.min || item.durationSeconds >= duration.max)) return false;
      if (filters.syncStatus !== "all" && item.syncStatus !== filters.syncStatus) return false;
    }
    if (minInteractions !== null && item.interactions < minInteractions) return false;
    if (minComments !== null && item.comments < minComments) return false;
    if (minShares !== null && item.shares < minShares) return false;
    if (filters.quickFilter === "discussed" && item.comments === 0) return false;
    if (filters.quickFilter === "shared" && item.shares === 0) return false;
    if (filters.quickFilter === "noInteractions" && item.interactions !== 0) return false;
    if (filters.quickFilter === "syncAttention" && item.platform === "TikTok" && item.syncStatus === "SUCCESS") return false;
    if (filters.quickFilter === "syncAttention" && item.platform !== "TikTok") return false;
    return !needle || normalizeSearch(`${item.title} ${item.searchText ?? ""} ${item.channel} ${item.platform}`).includes(needle);
  }).sort((left, right) => {
    const primary = sortValue(right, filters.sort) - sortValue(left, filters.sort);
    return (Number.isNaN(primary) ? 0 : primary)
      || right.interactions - left.interactions
      || (right.views ?? 0) - (left.views ?? 0)
      || left.id.localeCompare(right.id);
  });
}

export function accountMatchesReportFilters(
  account: { openId: string; lastSyncStatus?: string },
  filters: ReportFilters,
) {
  if (filters.accountId !== "all" && account.openId !== filters.accountId) return false;
  if (filters.syncStatus !== "all" && account.lastSyncStatus !== filters.syncStatus) return false;
  if (filters.quickFilter === "syncAttention" && account.lastSyncStatus === "SUCCESS") return false;
  return true;
}

export function summarizeContent(content: TopContent[]) {
  const totals = content.reduce((sum, item) => ({
    views: sum.views + (item.views ?? 0),
    likes: sum.likes + item.likes,
    comments: sum.comments + item.comments,
    shares: sum.shares + item.shares,
    interactions: sum.interactions + item.interactions,
  }), { views: 0, likes: 0, comments: 0, shares: 0, interactions: 0 });
  return {
    ...totals,
    videoCount: content.length,
    engagementRate: totals.views > 0 ? totals.interactions / totals.views * 100 : null,
  };
}

export function createReportCsv(content: TopContent[]) {
  const rows = [
    ["Xếp hạng", "Nền tảng", "Kênh", "Nội dung", "Ngày đăng", "Lượt xem", "Tương tác", "ER (%)", "URL"],
    ...content.map((item, index) => [
      index + 1, item.platform, item.channel, item.title, item.publishedAt ?? "",
      item.views ?? "", item.interactions, item.engagementRate?.toFixed(2) ?? "", item.url ?? "",
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.map((cell) => {
    const value = String(cell);
    const safeValue = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safeValue.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
}
