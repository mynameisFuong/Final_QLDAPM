"use client";

import type { IconType } from "react-icons";
import { useTranslations } from "next-intl";
import { LuCircleCheck, LuMail, LuMessageSquareMore } from "react-icons/lu";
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

  return (
    <header className="flex shrink-0 flex-col gap-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
      <div className="min-w-0 xl:flex-1">
        <div className="flex flex-wrap items-center gap-3 xl:gap-5">
          <h1
            className={`text-[28px] font-bold leading-none tracking-[-0.03em] sm:text-[34px] xl:text-[44px] ${ui.textPrimary}`}
          >
            {t("title")}
          </h1>
          <span
            className={`inline-flex h-8 items-center gap-2 rounded-full border border-[#E3E9F3] bg-white pl-1.5 pr-3.5 text-sm font-semibold shadow-[0_4px_12px_rgba(15,35,70,0.05)] xl:h-10 xl:pl-2 xl:pr-4 xl:text-[17px] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1B2E] dark:shadow-none ${ui.textPrimary}`}
          >
            <PlatformIcon icon="facebook" className="h-5 w-5 xl:h-6 xl:w-6" />
            Facebook
          </span>
        </div>
        <p className={`mt-2 text-sm leading-6 xl:mt-3 xl:text-base ${ui.textSecondary}`}>
          {t("subtitle")}
        </p>
      </div>

      <dl
        aria-label={t("statsAriaLabel")}
        className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 xl:w-[min(736px,calc(100vw-700px))] xl:shrink-0 xl:gap-3.5 [&::-webkit-scrollbar]:hidden"
      >
        <KpiCard
          label={t("conversations")}
          value={total}
          note={totalNote}
          icon={LuMessageSquareMore}
          tone={TONES.blue}
          pending={pending}
        />
        <KpiCard
          label={t("unread")}
          value={unread}
          note={unreadNote}
          icon={LuMail}
          tone={TONES.violet}
          pending={pending}
        />
        <KpiCard
          label={t("replied")}
          value={replied}
          note={repliedNote}
          icon={LuCircleCheck}
          tone={TONES.teal}
          pending={pending}
        />
      </dl>
    </header>
  );
}
