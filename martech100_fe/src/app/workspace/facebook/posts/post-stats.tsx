import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  CommentIcon,
  DocumentIcon,
  LikeIcon,
  ShareIcon,
} from "@/app/workspace/components/icons";

type Tone = "blue" | "purple" | "orange" | "teal";

const tones: Record<Tone, { icon: string; bar: string; glow: string }> = {
  blue: {
    icon: "bg-[#E8F1FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300",
    bar: "bg-[#4B8AF7]",
    glow: "bg-blue-400/10",
  },
  purple: {
    icon: "bg-[#F1E8FF] text-[#8B5CF6] dark:bg-violet-500/15 dark:text-violet-300",
    bar: "bg-[#B56EF5]",
    glow: "bg-violet-400/10",
  },
  orange: {
    icon: "bg-[#FFF1E2] text-[#F59E0B] dark:bg-amber-500/15 dark:text-amber-300",
    bar: "bg-[#FFB456]",
    glow: "bg-amber-400/10",
  },
  teal: {
    icon: "bg-[#DFF9F1] text-[#10B981] dark:bg-emerald-500/15 dark:text-emerald-300",
    bar: "bg-[#51D8BE]",
    glow: "bg-emerald-400/10",
  },
};

function formatMetric(value: number) {
  return new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function StatCard({
  label,
  value,
  description,
  icon,
  tone,
  loading,
}: {
  label: string;
  value?: number;
  description: string;
  icon: ReactNode;
  tone: Tone;
  loading: boolean;
}) {
  const palette = tones[tone];

  return (
    <article className="dashboard-reveal dashboard-hover-lift relative flex min-h-[108px] flex-col justify-between overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-[0_5px_20px_rgba(31,64,115,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <span className={`absolute -bottom-8 -right-7 h-20 w-28 rounded-full blur-2xl ${palette.glow}`} />
      <div className="relative flex items-start gap-3.5">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] ${palette.icon}`}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-medium text-[#64748B] dark:text-slate-400">{label}</p>
          {loading ? (
            <div className="mt-2 h-7 w-20 animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
          ) : (
            <p className="mt-0.5 text-[25px] font-bold leading-8 tracking-[-0.035em] text-[#17243D] dark:text-white">
              {value === undefined ? "—" : formatMetric(value)}
            </p>
          )}
        </div>
      </div>
      <div className="relative mt-2 flex items-end justify-between gap-2">
        <p className="min-w-0 flex-1 truncate text-[11px] text-[#8290A8] dark:text-slate-400" title={description}>{description}</p>
        <div aria-hidden="true" className="flex h-6 shrink-0 items-end gap-1 opacity-75">
          {[6, 10, 14, 18, 24].map((height) => (
            <span key={height} className={`w-1.5 rounded-t-full ${palette.bar}`} style={{ height }} />
          ))}
        </div>
      </div>
    </article>
  );
}

export type PostStatsSummary = {
  totalPosts: number;
  reactions: number;
  comments: number;
  shares: number;
  engagements: number;
};

export function PostStats({
  summary,
  loading,
  hasError,
}: {
  /**
   * Totals summed by the backend over EVERY post matching the current
   * filter, not just whatever page has been loaded into the browser — the
   * directory below only loads 500 posts at a time, so deriving these cards
   * from that in-memory list undercounts as soon as more exist.
   */
  summary: PostStatsSummary | null;
  loading: boolean;
  hasError: boolean;
}) {
  const t = useTranslations("posts.postStats");
  const unavailable = hasError || !summary;
  const metricDescription = (value?: number) =>
    value === undefined || unavailable ? t("dataUnavailable") : t("fromFacebookApi");

  return (
    <section aria-label={t("ariaLabel")} className="dashboard-stagger grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label={t("totalPosts")}
        value={unavailable ? undefined : summary.totalPosts}
        description={hasError ? t("loadError") : t("totalPostsDescription")}
        icon={<DocumentIcon className="h-5.5 w-5.5" />}
        tone="blue"
        loading={loading}
      />
      <StatCard
        label={t("totalEngagement")}
        value={unavailable ? undefined : summary.engagements}
        description={metricDescription(summary?.engagements)}
        icon={<LikeIcon className="h-5.5 w-5.5" />}
        tone="purple"
        loading={loading}
      />
      <StatCard
        label={t("totalComments")}
        value={unavailable ? undefined : summary.comments}
        description={metricDescription(summary?.comments)}
        icon={<CommentIcon className="h-5.5 w-5.5" />}
        tone="orange"
        loading={loading}
      />
      <StatCard
        label={t("totalShares")}
        value={unavailable ? undefined : summary.shares}
        description={metricDescription(summary?.shares)}
        icon={<ShareIcon className="h-5.5 w-5.5" />}
        tone="teal"
        loading={loading}
      />
    </section>
  );
}
