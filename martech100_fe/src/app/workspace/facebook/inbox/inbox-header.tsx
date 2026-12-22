"use client";

import Link from "next/link";
import type { IconType } from "react-icons";
import { useTranslations } from "next-intl";
import { LuChevronRight, LuClock, LuMail, LuMessageSquareMore } from "react-icons/lu";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { ui, type InboxStats } from "./inbox-model";

export type InboxHeaderProps = {
  stats: InboxStats;
  loading: boolean;
  /** Number of Fanpages returned by the inbox API. */
  pageCount: number;
};

type KpiTone = {
  card: string;
  tile: string;
  note: string;
};

// Full literal class strings so Tailwind's scanner picks every variant up.
const TONES = {
  blue: {
    card: "border-[#D6E4FB] bg-[linear-gradient(135deg,#F3F8FF_0%,#FFFFFF_100%)] dark:border-[rgba(64,136,255,0.28)] dark:bg-[linear-gradient(135deg,#10234A_0%,#0C1830_100%)]",
    tile: "bg-[#DCE9FF] text-[#1668D9] dark:bg-[#1F3F8F] dark:text-[#A9CBFF]",
    note: "text-[#2A6FD6] dark:text-[#7DB2FF]",
  },
  violet: {
    card: "border-[#E4DDFB] bg-[linear-gradient(135deg,#F7F4FF_0%,#FFFFFF_100%)] dark:border-[rgba(139,112,255,0.28)] dark:bg-[linear-gradient(135deg,#1C1945_0%,#111530_100%)]",
    tile: "bg-violet-100 text-violet-600 dark:bg-violet-600/40 dark:text-violet-100",
    note: "text-violet-600 dark:text-violet-300",
  },
  teal: {
    card: "border-[#CDEDE3] bg-[linear-gradient(135deg,#F1FBF7_0%,#FFFFFF_100%)] dark:border-[rgba(45,190,150,0.26)] dark:bg-[linear-gradient(135deg,#0D2B2E_0%,#0B1A26_100%)]",
    tile: "bg-emerald-100 text-emerald-600 dark:bg-emerald-600/35 dark:text-emerald-100",
    note: "text-emerald-600 dark:text-emerald-300",
  },
} satisfies Record<string, KpiTone>;

const numberFormatter = new Intl.NumberFormat("vi-VN");

function percentOf(part: number, total: number) {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

type KpiCardProps = {
  label: string;
  value: number;
  note: string;
  icon: IconType;
  tone: KpiTone;
  pending: boolean;
};

function KpiCard({ label, value, note, icon: Icon, tone, pending }: KpiCardProps) {
  const t = useTranslations("inbox.inboxHeader");
  return (
    <div
      className={`flex min-w-[188px] shrink-0 snap-start items-center gap-3 rounded-2xl border px-3.5 py-3 shadow-[0_8px_24px_rgba(15,35,70,0.05)] sm:min-w-0 sm:shrink xl:min-h-[88px] xl:gap-3.5 xl:px-4 dark:shadow-[0_16px_36px_rgba(0,0,0,0.28)] ${tone.card}`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl xl:h-12 xl:w-12 ${tone.tile}`}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5 xl:h-6 xl:w-6" />
      </span>
      <div className="@container min-w-0 flex-1">
        <dt className={`truncate text-[13px] font-medium leading-5 xl:text-[14px] ${ui.textSecondary}`}>{label}</dt>
        <dd className="mt-0.5 flex min-w-0 flex-col gap-0.5 @[136px]:flex-row @[136px]:items-baseline @[136px]:gap-2">
          {pending ? (
            <>
              <span className="block h-6 w-10 animate-pulse rounded-md bg-[#E3E9F3] dark:bg-white/10" />
              <span className="block h-3 w-16 animate-pulse rounded bg-[#E3E9F3] dark:bg-white/10" />
              <span className="sr-only">{t("loading")}</span>
            </>
          ) : (
            <>
              <span className={`text-[22px] font-bold leading-7 tracking-tight tabular-nums xl:text-[26px] xl:leading-8 ${ui.textPrimary}`}>
                {numberFormatter.format(value)}
              </span>
              <span className={`truncate text-xs font-medium ${tone.note}`}>{note}</span>
            </>
          )}
        </dd>
      </div>
    </div>
  );
}

export function InboxHeader({ stats, loading, pageCount }: InboxHeaderProps) {
  const t = useTranslations("inbox.inboxHeader");
  const pending = loading && stats.total === 0;
  const { total, unread, replied } = stats;

  const totalNote =
    pageCount > 0 ? t("fromFanpages", { count: numberFormatter.format(pageCount) }) : t("noFanpages");
  const unreadNote =
    total === 0 ? t("noConversations") : unread === 0 ? t("allRead") : t("percentOfConversations", { percent: percentOf(unread, total) });
  const repliedNote =
    total === 0 ? t("noConversations") : t("percentOfConversations", { percent: percentOf(replied, total) });

  void KpiCard;
  void TONES;

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-[12px] font-medium text-app-ink-muted sm:flex">
          <Link href="/platforms" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Martech100</Link>
          <LuChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          <Link href="/workspace/facebook" className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">Facebook</Link>
          <LuChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          <span aria-current="page" className="font-semibold text-app-ink">{t("title")}</span>
        </nav>
        <h1 className={`text-[18px] font-bold leading-tight tracking-[-0.02em] sm:sr-only ${ui.textPrimary}`}>
          {t("title")}
        </h1>
        <span
          className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-2.5 text-[11px] font-semibold text-app-ink"
        >
          <PlatformIcon icon="facebook" className="h-3.5 w-3.5" />
          Facebook
        </span>
      </div>

      <dl
        aria-label={t("statsAriaLabel")}
        className="flex flex-wrap items-center gap-1.5 text-xs"
      >
        <div
          title={totalNote}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-2.5 text-app-ink-muted"
        >
          <LuMessageSquareMore className="h-3.5 w-3.5 text-app-primary" aria-hidden="true" />
          <dt className="sr-only sm:not-sr-only">{t("conversations")}:</dt>
          <dd className="font-bold tabular-nums text-app-ink">
            {pending ? "—" : numberFormatter.format(total)}
          </dd>
        </div>
        <div
          title={unreadNote}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-2.5 text-app-ink-muted"
        >
          <LuMail className="h-3.5 w-3.5 text-violet-500" aria-hidden="true" />
          <dt className="sr-only sm:not-sr-only">{t("unread")}:</dt>
          <dd className="font-bold tabular-nums text-app-ink">
            {pending ? "—" : numberFormatter.format(unread)}
          </dd>
        </div>
        <div
          title={repliedNote}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-2.5 text-app-ink-muted"
        >
          <LuClock className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          <dt className="sr-only sm:not-sr-only">{t("replied")}:</dt>
          <dd className="font-bold tabular-nums text-app-ink">
            {pending ? "—" : numberFormatter.format(replied)}
          </dd>
        </div>
      </dl>
    </header>
  );
}
