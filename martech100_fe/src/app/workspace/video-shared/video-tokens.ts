/**
 * Shared design tokens and formatting helpers for video-centric workspaces
 * (YouTube and TikTok) so both platforms share one unified Navy Dark / Light
 * visual language.
 */
export const videoUi = {
  card: "rounded-2xl border border-[#E3E9F3] bg-white shadow-[0_8px_24px_rgba(15,35,70,0.04)] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0D1A2E] dark:shadow-[0_14px_32px_rgba(0,0,0,0.28)]",
  cardMuted:
    "rounded-2xl border border-[#E3E9F3] bg-[#F8FAFD] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0A1424]",
  inset:
    "border border-[#DCE4F0] bg-[#F6F9FD] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1E36]",
  input:
    "rounded-xl border border-[#DCE4F0] bg-white text-[#17243D] placeholder:text-[#8290A8] outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1E36] dark:text-[#E6EDF7] dark:placeholder:text-[#6B7A91] dark:focus:border-[#60A5FA]",
  divider: "border-[#E6ECF5] dark:border-[rgba(120,160,220,0.14)]",
  textPrimary: "text-[#13213A] dark:text-[#EEF4FC]",
  textSecondary: "text-[#52627A] dark:text-[#A3B1C6]",
  textMuted: "text-[#71819A] dark:text-[#7D8DA6]",
  primaryButton:
    "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(37,99,235,0.22)] transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50",
  secondaryButton:
    "inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-white px-3.5 text-xs font-semibold text-[#31435F] transition hover:border-[#B9C9E1] hover:bg-[#F4F8FD] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1E36] dark:text-[#D7E2F1] dark:hover:bg-white/[0.06]",
  dangerButton:
    "inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20",
  focusRing:
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/60 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-[#0D1A2E]",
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
