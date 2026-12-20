// Shared visual tokens, avatar helpers, and date/time formatting used across
// Facebook Inbox, Zalo Inbox, and Omnichannel Unified Inbox.

export const inboxUi = {
  /** Outer panel / card surface. */
  panel:
    "rounded-2xl border border-[#E3E9F3] bg-white shadow-[0_8px_24px_rgba(15,35,70,0.05)] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]/90 dark:shadow-[0_18px_40px_rgba(0,0,0,0.28)]",
  /** Nested surface: inputs, incoming bubbles, stat tiles. */
  inset:
    "border border-[#E3E9F3] bg-[#F4F7FC] dark:border-[rgba(120,160,220,0.12)] dark:bg-[#111F35]",
  /** Chat message timeline background. */
  timelineBg: "bg-[#F7F9FD] dark:bg-[#081325]/60",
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

export const CHANNEL_BADGE_STYLES = {
  FACEBOOK: {
    label: "Facebook",
    color: "#1877F2",
    pill: "border-[#1877F2]/25 bg-[#1877F2]/[0.08] text-[#1565D8] dark:border-[#1877F2]/35 dark:bg-[#1877F2]/15 dark:text-[#8DBBFF]",
  },
  ZALO: {
    label: "Zalo",
    color: "#0068FF",
    pill: "border-[#0068FF]/25 bg-[#0068FF]/[0.08] text-[#0059DB] dark:border-[#0068FF]/35 dark:bg-[#0068FF]/15 dark:text-[#7FB8FF]",
  },
} as const;

export function initials(name: string) {
  const words = name
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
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

export type TimeLabelFn = (key: string, values?: Record<string, string | number>) => string;

function toDate(value?: string | null) {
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
export function formatListTime(value?: string | null, now = new Date(), t?: TimeLabelFn) {
  const date = toDate(value);
  if (!date) return "";
  const diff = dayDifference(date, now);
  if (diff <= 0) return timeFormatter.format(date);
  if (diff === 1) return t ? t("yesterday") : "Hôm qua";
  return shortDateFormatter.format(date);
}

/** Bubble timestamp: always "HH:mm". */
export function formatMessageTime(value?: string | null) {
  const date = toDate(value);
  return date ? timeFormatter.format(date) : "";
}

/** Long form used in tooltips and the detail panel. */
export function formatDateTime(value?: string | null, t?: TimeLabelFn) {
  const date = toDate(value);
  if (!date) return t ? t("none") : "Chưa có";
  return `${timeFormatter.format(date)} · ${fullDateFormatter.format(date)}`;
}

/** Relative "x phút trước" style label. */
export function formatRelative(value?: string | null, now = new Date(), t?: TimeLabelFn) {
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

export type DayGroup<T> = {
  key: string;
  label: string;
  items: T[];
};

/** Generic day bucketing helper usable by both Facebook and Zalo timelines. */
export function groupItemsByDay<T>(
  items: T[],
  getTimestamp: (item: T) => string | null | undefined,
  now = new Date(),
  t?: TimeLabelFn,
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const date = toDate(getTimestamp(item));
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
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label, items: [item] });
  }
  return groups;
}
