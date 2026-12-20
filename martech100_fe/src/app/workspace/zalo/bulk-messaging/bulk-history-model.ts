import type { BulkCampaignItem } from "@/services/zaloBulkMessaging";

export type HistoryFilter = "all" | "CANCELLED" | "COMPLETED" | "active";

export const ACTIVE_STATUSES: readonly string[] = [
  "DRAFT",
  "SCHEDULED",
  "RUNNING",
  "PAUSED",
  "CANCELLING",
];

export const RETIRED_STATUSES: readonly string[] = [
  "CANCELLING",
  "CANCELLED",
  "COMPLETED",
];

export const historyFilters: ReadonlyArray<{
  id: HistoryFilter;
  label: string;
}> = [
  { id: "all", label: "Tất cả" },
  { id: "CANCELLED", label: "Đã hủy" },
  { id: "COMPLETED", label: "Hoàn tất" },
  { id: "active", label: "Đang xử lý" },
];

export const matchesFilter = (item: BulkCampaignItem, filter: HistoryFilter) =>
  filter === "all" ||
  (filter === "active"
    ? ACTIVE_STATUSES.includes(item.status)
    : item.status === filter);

export function mergeItems(
  current: BulkCampaignItem[],
  incoming: BulkCampaignItem[],
  page: number,
) {
  const ids = new Set(incoming.map((item) => item.id));
  const kept = current.filter((item) => !ids.has(item.id));
  return page === 1 ? [...incoming, ...kept] : [...kept, ...incoming];
}
