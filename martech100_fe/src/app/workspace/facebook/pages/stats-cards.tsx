import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { PostsSummary } from "../channels-data";
import { AlertIcon, CheckIcon, DocumentIcon, LayersIcon } from "@/app/workspace/components/icons";

type StatsCardsProps = {
  loading: boolean;
  hasError: boolean;
  totalPages: number;
  connectedCount: number;
  needsCheckCount: number;
  postsSummary: PostsSummary | null;
};

type StatCardProps = {
  label: string;
  value: string;
  description: string;
  icon: ReactNode;
  tone: "blue" | "green" | "orange" | "purple";
  loading?: boolean;
};

const toneStyles = {
  blue: {
    icon: "bg-[#EAF2FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300",
    glow: "bg-blue-400/10",
  },
  green: {
    icon: "bg-[#E7F9F0] text-[#16A66A] dark:bg-emerald-500/15 dark:text-emerald-300",
    glow: "bg-emerald-400/10",
  },
  orange: {
    icon: "bg-[#FFF3DF] text-[#F59E0B] dark:bg-amber-500/15 dark:text-amber-300",
    glow: "bg-amber-400/10",
  },
  purple: {
    icon: "bg-[#F1EAFE] text-[#8B5CF6] dark:bg-violet-500/15 dark:text-violet-300",
    glow: "bg-violet-400/10",
  },
};

function StatCard({ label, value, description, icon, tone, loading }: StatCardProps) {
  const style = toneStyles[tone];
  return (
    <article className="relative min-h-[118px] overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_5px_22px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827] sm:p-[18px]">
      <div className={`absolute -bottom-10 -right-8 h-24 w-32 rotate-[-12deg] rounded-[50%] blur-2xl ${style.glow}`} />
      <div className="relative flex items-start gap-4">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] ${style.icon}`}>
          {icon}
        </div>
        <div className="min-w-0 pt-0.5">
          <p className="truncate text-[13px] font-medium text-[#71819A] dark:text-slate-400">{label}</p>
          {loading ? (
            <div className="mt-2 h-7 w-16 animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
          ) : (
            <p className="mt-0.5 text-[26px] font-bold leading-8 tracking-[-0.03em] text-[#13213A] dark:text-slate-100">{value}</p>
          )}
          <p className="mt-1 truncate text-xs text-[#71819A] dark:text-slate-400">{description}</p>
        </div>
      </div>
    </article>
  );
}

export function StatsCards({
  loading,
  hasError,
  totalPages,
  connectedCount,
  needsCheckCount,
  postsSummary,
}: StatsCardsProps) {
  const t = useTranslations("channels");
  const tc = useTranslations("channels.statsCards");
  const postsUnavailable = hasError || postsSummary === null;
  return (
    <section aria-label={tc("ariaLabel")} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <StatCard
        label={tc("totalPages")}
        value={hasError ? "—" : String(totalPages)}
        description={hasError ? t("dataUnavailable") : tc("totalPagesDescription")}
        icon={<LayersIcon className="h-6 w-6" />}
        tone="blue"
        loading={loading}
      />
      <StatCard
        label={tc("connected")}
        value={hasError ? "—" : String(connectedCount)}
        description={hasError ? t("dataUnavailable") : tc("connectedDescription")}
        icon={<CheckIcon className="h-6 w-6" />}
        tone="green"
        loading={loading}
      />
      <StatCard
        label={tc("needsCheck")}
        value={hasError ? "—" : String(needsCheckCount)}
        description={hasError ? t("dataUnavailable") : tc("needsCheckDescription")}
        icon={<AlertIcon className="h-6 w-6" />}
        tone="orange"
        loading={loading}
      />
      <StatCard
        label={tc("totalPosts")}
        value={postsUnavailable ? "—" : String(postsSummary.total)}
        description={postsUnavailable ? t("dataUnavailable") : tc("totalPostsDescription")}
        icon={<DocumentIcon className="h-6 w-6" />}
        tone="purple"
        loading={loading}
      />
      <StatCard
        label={tc("postsToday")}
        value={postsUnavailable ? "—" : String(postsSummary.today)}
        description={postsUnavailable ? t("dataUnavailable") : tc("postsTodayDescription")}
        icon={<DocumentIcon className="h-6 w-6" />}
        tone="purple"
        loading={loading}
      />
      <StatCard
        label={tc("postsLast7Days")}
        value={postsUnavailable ? "—" : String(postsSummary.last7Days)}
        description={postsUnavailable ? t("dataUnavailable") : tc("postsLast7DaysDescription")}
        icon={<DocumentIcon className="h-6 w-6" />}
        tone="purple"
        loading={loading}
      />
    </section>
  );
}

