/**
 * Shared design tokens and formatting helpers for video-centric workspaces
 * (YouTube and TikTok) so both platforms share one unified Navy Dark / Light
 * visual language.
 */
export const videoUi = {
  card: "rounded-2xl border border-app-border bg-app-surface shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.22)]",
  cardMuted:
    "rounded-2xl border border-app-border bg-app-muted/60",
  inset:
    "border border-app-border bg-app-field",
  input:
    "rounded-xl border border-app-border bg-app-field text-app-ink placeholder:text-app-ink-muted/70 outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15",
  divider: "border-app-border",
  textPrimary: "text-app-ink",
  textSecondary: "text-app-ink-muted",
  textMuted: "text-app-ink-muted",
  primaryButton:
    "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-app-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-50",
  secondaryButton:
    "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3.5 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-blue-500/40",
  dangerButton:
    "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-300 bg-rose-50 px-3 text-[13px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/35 dark:bg-rose-500/12 dark:text-rose-300 dark:hover:bg-rose-500/20",
  focusRing:
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-primary/60 focus-visible:ring-offset-1",
} as const;

export const VIDEO_STAT_TONES = {
  blue: {
    card: "border-[#D6E4FB] bg-[linear-gradient(135deg,#F3F8FF_0%,#FFFFFF_100%)] dark:border-[rgba(64,136,255,0.28)] dark:bg-[linear-gradient(135deg,#10234A_0%,#0C1830_100%)]",
    icon: "bg-[#DCE9FF] text-[#1668D9] dark:bg-[#1F3F8F] dark:text-[#A9CBFF]",
    note: "text-[#2A6FD6] dark:text-[#7DB2FF]",
  },
  violet: {
    card: "border-[#E4DDFB] bg-[linear-gradient(135deg,#F7F4FF_0%,#FFFFFF_100%)] dark:border-[rgba(139,112,255,0.28)] dark:bg-[linear-gradient(135deg,#1C1945_0%,#111530_100%)]",
    icon: "bg-violet-100 text-violet-600 dark:bg-violet-600/35 dark:text-violet-200",
    note: "text-violet-600 dark:text-violet-300",
  },
  emerald: {
    card: "border-[#CDEFE0] bg-[linear-gradient(135deg,#F2FBF7_0%,#FFFFFF_100%)] dark:border-[rgba(16,185,129,0.26)] dark:bg-[linear-gradient(135deg,#0D2A24_0%,#0C1826_100%)]",
    icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200",
    note: "text-emerald-700 dark:text-emerald-300",
  },
  amber: {
    card: "border-[#FBE6C7] bg-[linear-gradient(135deg,#FFF9F0_0%,#FFFFFF_100%)] dark:border-[rgba(245,158,11,0.26)] dark:bg-[linear-gradient(135deg,#2D210E_0%,#141522_100%)]",
    icon: "bg-amber-100 text-amber-700 dark:bg-amber-500/25 dark:text-amber-200",
    note: "text-amber-700 dark:text-amber-300",
  },
  rose: {
    card: "border-[#FAD7DF] bg-[linear-gradient(135deg,#FFF5F7_0%,#FFFFFF_100%)] dark:border-[rgba(244,63,94,0.26)] dark:bg-[linear-gradient(135deg,#2E1320_0%,#141425_100%)]",
    icon: "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-200",
    note: "text-rose-600 dark:text-rose-300",
  },
  cyan: {
    card: "border-[#CCEBF4] bg-[linear-gradient(135deg,#F1FAFD_0%,#FFFFFF_100%)] dark:border-[rgba(6,182,212,0.26)] dark:bg-[linear-gradient(135deg,#0D2635_0%,#0B1728_100%)]",
    icon: "bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-200",
    note: "text-cyan-700 dark:text-cyan-300",
  },
} as const;

export type VideoStatTone = keyof typeof VIDEO_STAT_TONES;

export type VideoPeriodValue = "7" | "30" | "90" | "custom" | "all";

const numberFmt = new Intl.NumberFormat("vi-VN");
const compactFmt = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatVideoNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  return Number.isFinite(num) ? numberFmt.format(num) : "—";
}

export function formatVideoCompact(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  return Math.abs(num) >= 1000 ? compactFmt.format(num) : numberFmt.format(num);
}

export function formatVideoDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function formatVideoDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDay: string, deltaDays: number): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

export function computePeriodRange(
  period: VideoPeriodValue,
  customFrom: string,
  customTo: string,
): { from: string; to: string } | null {
  if (period === "all") return null;
  const today = todayIsoDate();
  if (period === "custom") {
    const to = customTo || today;
    const from = customFrom && customFrom <= to ? customFrom : addDaysIso(to, -29);
    return { from, to };
  }
  const days = Number(period);
  return { from: addDaysIso(today, -(days - 1)), to: today };
}
