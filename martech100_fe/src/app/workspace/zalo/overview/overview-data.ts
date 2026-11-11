import type { ZaloWorkspaceConversation } from "../zalo-workspace-data";

export type OverviewConversation = ZaloWorkspaceConversation & { needsReply?: boolean };
export type OverviewAccount = {
  accountId: string;
  displayName: string | null;
  avatarUrl: string | null;
  connected: boolean;
  status: string;
};
export type PerformanceEmployee = {
  employee_id: string;
  username: string;
  rank: number | null;
  sent_messages: number;
  handled_conversations: number;
  response_samples: number;
  average_response_seconds: number | null;
};
export type OverviewResult = {
  conversations: OverviewConversation[] | null;
  accounts: OverviewAccount[] | null;
  customers: number | null;
  ranking: PerformanceEmployee[] | null;
  rankingTotal: number | null;
  errors: Partial<Record<"inbox" | "accounts" | "customers" | "ranking", string>>;
  range: { from: string; to: string };
};

export type DateRange = { from: string; to: string };
export type Period = "day" | "week" | "month" | "custom";
const DAY = 86_400_000;

export function localDay(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

export function presetRange(period: Exclude<Period, "custom">, now = new Date()): DateRange {
  const to = localDay(now);
  const days = period === "day" ? 1 : period === "week" ? 7 : 30;
  return { from: new Date(Date.parse(to) - (days - 1) * DAY).toISOString().slice(0, 10), to };
}

export function validRange(range: DateRange): boolean {
  const dates = [range.from, range.to];
  if (dates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) return false;
  const span = Date.parse(range.to) - Date.parse(range.from);
  return span >= 0 && span < 366 * DAY;
}

export function inRange(timestamp: string | null, range: DateRange): boolean {
  if (!timestamp) return false;
  const time = Date.parse(timestamp);
  return time >= Date.parse(`${range.from}T00:00:00+07:00`) && time < Date.parse(`${range.to}T00:00:00+07:00`) + DAY;
}

export function uniqueConversations(rows: OverviewConversation[]): OverviewConversation[] {
  return Array.from(new Map(rows.map((row) => [row.conversationId, row])).values());
}

export function waitingConversations(rows: OverviewConversation[]): OverviewConversation[] {
  return rows.filter((row) => row.threadType === "USER" && row.needsReply === true && row.lastMessageAt && Number.isFinite(Date.parse(row.lastMessageAt)))
    .sort((a, b) => Date.parse(a.lastMessageAt!) - Date.parse(b.lastMessageAt!));
}

export type DailyInteraction = { date: string; label: string; conversations: number; messages: number };

/** Capped inbox previews must never be presented as full daily totals. */
export function completeHistoryTrend(rows: OverviewConversation[], range: DateRange): DailyInteraction[] | null {
  if (!validRange(range) || rows.some((row) => new Set(row.messages.map((message) => message.id)).size !== row.messageCount)) return null;
  const days = new Map<string, { messages: Set<string>; conversations: Set<string> }>();
  for (let time = Date.parse(range.from); time <= Date.parse(range.to); time += DAY) {
    days.set(new Date(time).toISOString().slice(0, 10), { messages: new Set(), conversations: new Set() });
  }
  for (const row of uniqueConversations(rows)) {
    for (const message of row.messages) {
      if (!Number.isFinite(Date.parse(message.sentAt))) return null;
      const day = days.get(localDay(new Date(message.sentAt)));
      if (!day || message.undoneAt) continue;
      day.messages.add(`${row.account.accountId}:${message.id}`);
      day.conversations.add(row.conversationId);
    }
  }
  return Array.from(days, ([date, counts]) => ({ date, label: `${date.slice(8, 10)}/${date.slice(5, 7)}`, conversations: counts.conversations.size, messages: counts.messages.size }));
}
