// Shared types, derived helpers and visual tokens for the Facebook "Tin nhắn"
// module. Everything here is derived from what /api/facebook/inbox returns —
// no field is invented.

export type FacebookPage = {
  id: string;
  name: string;
  pictureUrl?: string;
};

export type MessageAttachmentType = "image" | "video" | "file" | "sticker" | "audio";

export type MessageAttachment = {
  id: string;
  type: MessageAttachmentType;
  url: string;
  thumbnailUrl?: string;
  name?: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
};

export type InboxMessage = {
  id: string;
  /** Null for an attachment-only message (no caption). */
  message: string | null;
  attachments?: MessageAttachment[];
  createdTime?: string;
  from: { id?: string; name: string };
  isFromPage: boolean;
};

export type CustomerTag = {
  id: string;
  name: string;
  color: string;
  /** Present on tags from the catalogue; absent on a customer's own chips. */
  pageId?: string;
};

export type InboxConversation = {
  /** Facebook's thread id — null for a thread only ever seen via webhook. */
  id: string | null;
  /** Our own row id: always present, so it keys the list and addresses pins. */
  threadId: string;
  updatedTime?: string;
  link?: string;
  messageCount: number;
  unreadCount: number;
  pinnedAt?: string | null;
  customer: { id?: string; customerId?: string; name: string; tags?: CustomerTag[] };
  page: FacebookPage & { rowId?: string };
  messages: InboxMessage[];
};

export type PageWarning = {
  pageId: string;
  pageName: string;
  message: string;
};

export type InboxResponse = {
  conversations?: InboxConversation[];
  pages?: FacebookPage[];
  warnings?: PageWarning[];
  error?: string;
};

/** "important" is a per-browser flag (localStorage), not a backend field. */
export type InboxTab = "all" | "unread" | "important";

export type InboxStats = {
  /** Number of loaded conversations. */
  total: number;
  /** Conversations with unread messages that were not opened in this session. */
  unread: number;
  /** Conversations whose latest message was sent by the Page. */
  replied: number;
};

/* ------------------------------------------------------------------ */
/* Derived helpers                                                     */
/* ------------------------------------------------------------------ */

export function initials(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(-2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "?"
  );
}

// Full literal class strings so Tailwind's scanner picks every variant up.
const AVATAR_TONES = [
  "bg-sky-100 text-sky-700 ring-sky-200 dark:bg-sky-500/20 dark:text-sky-200 dark:ring-sky-400/30",
  "bg-violet-100 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-200 dark:ring-violet-400/30",
  "bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:ring-emerald-400/30",
  "bg-amber-100 text-amber-700 ring-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/30",
  "bg-rose-100 text-rose-700 ring-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:ring-rose-400/30",
  "bg-blue-100 text-blue-700 ring-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:ring-blue-400/30",
] as const;

/** Deterministic initials-avatar colours (light + dark) for a name. */
export function avatarTone(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function toDate(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayDifference(date: Date, now: Date) {
  return Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
}

/** Translator for the small set of user-facing time/date labels these helpers produce. */
export type TimeLabelFn = (key: string, values?: Record<string, string | number>) => string;

const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const shortDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
});

const fullDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Conversation list stamp: "10:24" today, "Hôm qua", otherwise "12/04". */
export function formatListTime(value?: string, now = new Date(), t?: TimeLabelFn) {
  const date = toDate(value);
  if (!date) return "";
  const diff = dayDifference(date, now);
  if (diff <= 0) return timeFormatter.format(date);
  if (diff === 1) return t ? t("yesterday") : "Hôm qua";
  return shortDateFormatter.format(date);
}

/** Bubble timestamp: always "HH:mm". */
export function formatMessageTime(value?: string) {
  const date = toDate(value);
  return date ? timeFormatter.format(date) : "";
}

/** Long form used in tooltips and the customer panel. */
export function formatDateTime(value?: string, t?: TimeLabelFn) {
  const date = toDate(value);
  if (!date) return t ? t("none") : "Chưa có";
  return `${timeFormatter.format(date)} · ${fullDateFormatter.format(date)}`;
}

/** Relative "x phút trước" style label. */
export function formatRelative(value?: string, now = new Date(), t?: TimeLabelFn) {
  const date = toDate(value);
  if (!date) return t ? t("none") : "Chưa có";
  const minutes = Math.max(0, Math.round((now.getTime() - date.getTime()) / 60_000));
  if (minutes < 1) return t ? t("justNow") : "Vừa xong";
  if (minutes < 60) return t ? t("minutesAgo", { count: minutes }) : `${minutes} phút trước`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t ? t("hoursAgo", { count: hours }) : `${hours} giờ trước`;
  const days = Math.round(hours / 24);
  if (days < 30) return t ? t("daysAgo", { count: days }) : `${days} ngày trước`;
  return fullDateFormatter.format(date);
}

export type MessageDayGroup = {
  key: string;
  label: string;
  messages: InboxMessage[];
};

/** Split messages into day buckets labelled "Hôm nay", "Hôm qua" or a date. */
export function groupMessagesByDay(
  messages: InboxMessage[],
  now = new Date(),
  t?: TimeLabelFn,
): MessageDayGroup[] {
  const groups: MessageDayGroup[] = [];
  for (const message of messages) {
    const date = toDate(message.createdTime);
    const key = date ? String(startOfDay(date)) : "unknown";
    let label = t ? t("unknown") : "Không rõ thời gian";
    if (date) {
      const diff = dayDifference(date, now);
      label =
        diff <= 0
          ? t
            ? t("today")
            : "Hôm nay"
          : diff === 1
            ? t
              ? t("yesterday")
              : "Hôm qua"
            : fullDateFormatter.format(date);
    }
    const last = groups.at(-1);
    if (last && last.key === key) last.messages.push(message);
    else groups.push({ key, label, messages: [message] });
  }
  return groups;
}

const URL_PATTERN = /https?:\/\/[^\s<>"')]+/gi;

/** Links found in a message body (for rendering link preview cards). */
export function extractLinks(text: string | null | undefined) {
  const links: Array<{ url: string; host: string }> = [];
  for (const match of text?.match(URL_PATTERN) ?? []) {
    try {
      const url = new URL(match);
      if (url.protocol === "http:" || url.protocol === "https:") {
        links.push({ url: url.toString(), host: url.hostname.replace(/^www\./, "") });
      }
    } catch {
      // ignore malformed candidates
    }
  }
  return links;
}

export function latestMessage(conversation: InboxConversation) {
  return conversation.messages.at(-1);
}

/** True when the Page sent the latest message. */
export function hasPageReplied(conversation: InboxConversation) {
  return latestMessage(conversation)?.isFromPage === true;
}

/** Most recent message written by the customer, if any. */
export function lastCustomerMessage(conversation: InboxConversation) {
  for (let index = conversation.messages.length - 1; index >= 0; index -= 1) {
    if (!conversation.messages[index].isFromPage) return conversation.messages[index];
  }
  return undefined;
}

export function facebookPageUrl(page: FacebookPage) {
  return `https://www.facebook.com/${encodeURIComponent(page.id)}`;
}

/* ------------------------------------------------------------------ */
/* Visual tokens (dark navy target, light-mode equivalents)            */
/* ------------------------------------------------------------------ */

export const ui = {
  /** Outer panel / card surface. */
  panel:
    "rounded-2xl border border-[#E3E9F3] bg-white shadow-[0_8px_24px_rgba(15,35,70,0.05)] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]/90 dark:shadow-[0_18px_40px_rgba(0,0,0,0.28)]",
  /** Nested surface: inputs, incoming bubbles, stat tiles. */
  inset:
    "border border-[#E3E9F3] bg-[#F4F7FC] dark:border-[rgba(120,160,220,0.12)] dark:bg-[#111F35]",
  divider: "border-[#E8EDF5] dark:border-[rgba(120,160,220,0.12)]",
  textPrimary: "text-[#17243D] dark:text-[#E6EDF7]",
  textSecondary: "text-[#52627A] dark:text-[#A3B1C6]",
  textMuted: "text-[#8290A8] dark:text-[#6B7A91]",
  /** Square icon button (36px). */
  iconButton:
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E3E9F3] bg-white text-[#52627A] transition hover:border-[#C9D8EE] hover:text-[#17243D] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white",
  primaryButton:
    "bg-[#1877F2] text-white shadow-[0_8px_20px_rgba(24,119,242,0.32)] transition hover:bg-[#166FE5] disabled:cursor-not-allowed disabled:opacity-50",
  /** Pill badge with the unread count. */
  countBadge:
    "flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1877F2] px-1.5 text-[11px] font-bold leading-none text-white",
  focusRing:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2]",
} as const;
