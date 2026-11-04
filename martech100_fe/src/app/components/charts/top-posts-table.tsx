"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowUpRight,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Video,
} from "lucide-react";
import type { PostMetric, PostMediaType } from "@/types/insights";
import { formatCurrency, formatNumber } from "./chart-kit";

type SortKey = "reach" | "engagement" | "costEfficiency";

const SORT_IDS: SortKey[] = ["reach", "engagement", "costEfficiency"];

const MEDIA_ICON: Record<PostMediaType, typeof FileText> = {
  status: FileText,
  photo: ImageIcon,
  video: Video,
  reel: Film,
  link: Link2,
};

/** The post's own photo when it has one; otherwise the generic media-type icon it always had. */
function PostThumbnail({
  post,
  icon: Icon,
}: {
  post: PostMetric;
  icon: typeof FileText;
}) {
  const t = useTranslations("components.topPostsTable");
  const [failed, setFailed] = useState(false);
  const mediaLabel = t(`mediaType.${post.mediaType}`);

  if (post.thumbnailUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- URL is returned dynamically by Facebook Graph API
      <img
        src={post.thumbnailUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="mt-0.5 h-8 w-8 shrink-0 rounded-lg object-cover"
      />
    );
  }

  return (
    <span
      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F1F5FB] text-[#52627A] dark:bg-slate-800 dark:text-slate-400"
      title={mediaLabel}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">{mediaLabel}</span>
    </span>
  );
}

/** ER badge: green when healthy, amber when weak — paired with the number. */
function EngagementRateBadge({ value }: { value: number }) {
  const tone =
    value >= 4
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
      : value >= 2
        ? "bg-[#F1F5FB] text-[#52627A] dark:bg-slate-800 dark:text-slate-300"
        : "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";

  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums ${tone}`}
    >
      {value.toFixed(2)}%
    </span>
  );
}

export function TopPostsTable({ posts }: { posts: PostMetric[] }) {
  const t = useTranslations("components.topPostsTable");
  const [sort, setSort] = useState<SortKey>("reach");
  const SORTS = SORT_IDS.map((id) => ({ id, label: t(`sort.${id}`) }));

  const rows = useMemo(() => {
    const sorted = [...posts];
    if (sort === "reach") {
      sorted.sort((a, b) => b.reach - a.reach);
    } else if (sort === "engagement") {
      sorted.sort((a, b) => b.engagement - a.engagement);
    } else {
      // Cost efficiency = cheapest cost per engagement. Unboosted posts have
      // no cost to compare, so they sort last rather than winning by default.
      const costPer = (post: PostMetric) =>
        post.ads && post.engagement > 0
          ? post.ads.spend / post.engagement
          : Number.POSITIVE_INFINITY;
      sorted.sort((a, b) => costPer(a) - costPer(b));
    }
    return sorted.slice(0, 8);
  }, [posts, sort]);

  return (
    <section className="rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_4px_18px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold tracking-[-0.01em] text-[#17243D] dark:text-slate-100">
            {t("title")}
          </h3>
          <p className="mt-0.5 text-[12px] text-[#71819A] dark:text-slate-400">
            {t("subtitle")}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={t("sortAriaLabel")}
          className="flex flex-wrap gap-1 rounded-xl bg-[#F1F5FB] p-1 dark:bg-slate-800/70"
        >
          {SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={sort === option.id}
              onClick={() => setSort(option.id)}
              className={`rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
                sort === option.id
                  ? "bg-white text-[#17243D] shadow-sm dark:bg-[#111827] dark:text-slate-100"
                  : "text-[#52627A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[840px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-[#E5EBF5] dark:border-slate-800">
              <th scope="col" className="py-2 pr-3 text-left font-semibold text-[#52627A] dark:text-slate-400">
                {t("columns.post")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                Reach
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                {t("columns.engagement")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                {t("columns.shares")}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                ER
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                Click / CTR
              </th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-[#52627A] dark:text-slate-400">
                {t("columns.cost")}
              </th>
              <th scope="col" className="py-2 pl-3 text-right font-semibold text-[#52627A] dark:text-slate-400">
                <span className="sr-only">{t("columns.action")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((post) => {
              const Icon = MEDIA_ICON[post.mediaType];
              return (
                <tr
                  key={post.postId}
                  className="border-b border-[#F1F5FB] transition hover:bg-[#F8FAFE] dark:border-slate-800/60 dark:hover:bg-white/[0.03]"
                >
                  <td className="max-w-[320px] py-2.5 pr-3">
                    <div className="flex items-start gap-2.5">
                      <PostThumbnail post={post} icon={Icon} />
                      <span className="min-w-0">
                        <span className="line-clamp-2 font-medium text-[#17243D] dark:text-slate-100">
                          {post.message}
                        </span>
                        <span className="mt-0.5 block text-[12px] text-[#8290A8] dark:text-slate-500">
                          {new Date(post.createdTime).toLocaleDateString("vi-VN")}
                          {" · "}
                          {post.pageName}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#17243D] dark:text-slate-200">
                    {formatNumber(post.reach)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#17243D] dark:text-slate-200">
                    {formatNumber(post.engagement)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#17243D] dark:text-slate-200">
                    {formatNumber(post.shares)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <EngagementRateBadge value={post.engagementRate} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#17243D] dark:text-slate-200">
                    {formatNumber(post.linkClicks)}
                    <span className="block text-[12px] text-[#8290A8] dark:text-slate-500">
                      {post.ctr.toFixed(2)}%
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#17243D] dark:text-slate-200">
                    {post.ads ? (
                      <>
                        {formatCurrency(post.ads.spend)}
                        <span className="block text-[12px] text-[#8290A8] dark:text-slate-500">
                          {t("costPerEngagement", { cost: formatCurrency(Math.round(post.ads.spend / Math.max(post.engagement, 1))) })}
                        </span>
                      </>
                    ) : (
                      <span className="text-[#A3B0C4] dark:text-slate-600">{t("noAds")}</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Link
                      href={`/workspace/facebook/posts/performance/${post.postId}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5EBF5] px-2.5 text-[12px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] hover:text-[#17243D] dark:border-slate-700 dark:text-slate-400 dark:hover:bg-white/5"
                    >
                      {t("columns.detail")}
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
