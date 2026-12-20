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
  platform: "TikTok",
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
