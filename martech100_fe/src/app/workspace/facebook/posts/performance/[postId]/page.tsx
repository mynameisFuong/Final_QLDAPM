"use client";

import { use, useEffect, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Film,
  Heart,
  MessageCircle,
  MousePointerClick,
  Percent,
  PlayCircle,
  Share2,
  Wallet,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { MetricCard } from "@/app/components/metrics/metric-card";
import { NegativeFeedbackWidget } from "@/app/components/metrics/negative-feedback-widget";
import {
  ReactionBreakdownChart,
  VideoRetentionChart,
} from "@/app/components/charts/post-charts";
import {
  formatCompact,
  formatCurrency,
  formatNumber,
} from "@/app/components/charts/chart-kit";
import { fetchInsightPages, fetchPostById } from "@/lib/insights-client";
import type { PostMetric } from "@/types/insights";

const MEDIA_LABEL: Record<string, string> = {
  status: "Bài văn bản",
  photo: "Bài ảnh",
  video: "Video",
  reel: "Reels",
  link: "Bài liên kết",
};

export default function PostDetailPage({
  params,
}: {
  params: Promise<{ postId: string }>;
}) {
  const { postId } = use(params);
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [post, setPost] = useState<PostMetric | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    fetchInsightPages()
      .then((pages) => fetchPostById(postId, pages))
      .then((result) => {
        if (!cancelled) setPost(result ?? null);
      })
      .catch(() => {
        if (!cancelled) setPost(null);
      });

    return () => {
      cancelled = true;
    };
  }, [postId]);

  if (post === undefined) {
    return (
      <DashboardShell
        platform="facebook"
        activeItem="posts"
        mobileTitle="Chi tiết bài đăng"
        searchValue={search}
        onSearchChange={setSearch}
      >
        <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6">
          <p className="text-[13px] text-[#71819A] dark:text-slate-400">
            Đang tải bài viết...
          </p>
        </div>
      </DashboardShell>
    );
  }

  if (!post) {
    return (
      <DashboardShell
        platform="facebook"
        activeItem="posts"
        mobileTitle="Chi tiết bài đăng"
        searchValue={search}
        onSearchChange={setSearch}
      >
        <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6">
          <p className="text-[15px] font-semibold text-[#17243D] dark:text-slate-100">
            Không tìm thấy bài viết
          </p>
          <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
            Bài viết <span className="font-mono">{postId}</span> không tồn tại
            hoặc đã bị xoá.
          </p>
          <Link
            href="/workspace/facebook/posts/performance"
            className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-xl bg-app-primary px-4 text-[13px] font-semibold text-white transition hover:bg-app-primary-hover"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Về danh sách bài đăng
          </Link>
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      platform="facebook"
      activeItem="posts"
      mobileTitle="Chi tiết bài đăng"
      searchValue={search}
      onSearchChange={setSearch}
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6">
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#71819A] dark:text-slate-400">
          <Link href="/platforms" className="transition hover:text-app-primary">Martech100</Link>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <Link href="/workspace/facebook" className="transition hover:text-app-primary">Facebook</Link>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <Link href="/workspace/facebook/posts" className="transition hover:text-app-primary">Bài viết</Link>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span aria-current="page" className="text-[#465A78] dark:text-slate-300">Chi tiết bài đăng</span>
        </nav>
        <Link
          href="/workspace/facebook/posts/performance"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-app-ink-muted transition hover:text-app-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Về danh sách bài đăng
        </Link>

        {/* ------------------------------------------------ post preview */}
        <article className="mt-4 mb-5 rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-[0_4px_18px_rgba(28,56,104,0.055)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#71819A] dark:text-slate-400">
            <span className="rounded-full bg-[#F1F5FB] px-2 py-0.5 font-semibold text-[#52627A] dark:bg-slate-800 dark:text-slate-300">
              {MEDIA_LABEL[post.mediaType] ?? post.mediaType}
            </span>
            <span>{post.pageName}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={post.createdTime}>
              {new Date(post.createdTime).toLocaleString("vi-VN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </div>

          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-[#17243D] dark:text-slate-100">
            {post.message}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {/* Media placeholder: mock data carries no real asset URL. */}
            <div className="flex h-24 w-40 items-center justify-center rounded-xl bg-[#F1F5FB] text-[#8290A8] dark:bg-slate-800 dark:text-[#B8C7DC]">
              {post.mediaType === "video" || post.mediaType === "reel" ? (
                <Film className="h-7 w-7" aria-hidden="true" />
              ) : (
                <Eye className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
            <a
              href={post.permalink}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E5EBF5] px-3 text-[13px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-400 dark:hover:bg-white/5"
            >
              Xem trên Facebook
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </article>

        {/* ------------------------------------------- headline metrics */}
        <section
          aria-label="Chỉ số bài viết"
          className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <MetricCard
            label="Lượt tiếp cận"
            value={formatCompact(post.reach)}
            icon={Eye}
            hint={`${formatCompact(post.impressions)} lượt hiển thị`}
          />
          <MetricCard
            label="Tổng tương tác"
            value={formatCompact(post.engagement)}
            icon={Heart}
            hint={`ER ${post.engagementRate.toFixed(2)}%`}
          />
          <MetricCard
            label="Bình luận / Chia sẻ"
            value={`${formatNumber(post.comments)} / ${formatNumber(post.shares)}`}
            icon={MessageCircle}
            hint="comments / shares"
          />
          <MetricCard
            label="Click liên kết"
            value={formatNumber(post.linkClicks)}
            icon={MousePointerClick}
            hint={`CTR ${post.ctr.toFixed(2)}%`}
          />
        </section>

        {/* ------------------------------------- reactions + negative fb */}
        <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ReactionBreakdownChart
            reactions={post.reactions}
            total={post.reactionsTotal}
          />
          <NegativeFeedbackWidget
            metric={post.negativeFeedback}
            showUnlikePage={false}
            description={`Trên ${formatNumber(post.reach)} lượt tiếp cận của bài viết này`}
          />
        </div>

        {/* ------------------------------------------- video analytics */}
        {post.video && (
          <>
            <section
              aria-label="Chỉ số video"
              className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <MetricCard
                label="Lượt xem 3 giây"
                value={formatCompact(post.video.views3s)}
                icon={PlayCircle}
                hint="3-second views"
              />
              <MetricCard
                label="Lượt xem 1 phút"
                value={formatCompact(post.video.views1min)}
                icon={PlayCircle}
                hint="1-minute views"
              />
              <MetricCard
                label="Thời gian xem TB"
                value={`${post.video.avgWatchTimeSeconds}s`}
                icon={Clock}
                hint={`trên ${post.video.durationSeconds}s thời lượng`}
              />
              <MetricCard
                label="Tỷ lệ xem hết"
                value={`${(
                  post.video.retentionCurve[post.video.retentionCurve.length - 1]
                    ?.retentionPercent ?? 0
                ).toFixed(1)}%`}
                icon={Film}
                hint="người xem còn lại ở giây cuối"
              />
            </section>

            <div className="mb-5">
              <VideoRetentionChart video={post.video} />
            </div>
          </>
        )}

        {/* --------------------------------------------- ads performance */}
        {post.ads ? (
          <section
            aria-label="Hiệu quả quảng cáo"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <MetricCard
              label="Chi tiêu thực tế"
              value={formatCurrency(post.ads.spend)}
              icon={Wallet}
              hint="tổng ngân sách đã tiêu"
            />
            <MetricCard
              label="CPC"
              value={formatCurrency(post.ads.cpc)}
              polarity="lower-is-better"
              icon={MousePointerClick}
              hint={`${formatNumber(post.ads.linkClicks)} click`}
            />
            <MetricCard
              label="Hội thoại Inbox"
              value={formatNumber(post.ads.messagingConversations)}
              icon={MessageCircle}
              hint="chuyển đổi ra tin nhắn"
            />
            <MetricCard
              label="Chi phí / tin nhắn"
              value={formatCurrency(post.ads.costPerMessage)}
              polarity="lower-is-better"
              icon={Percent}
              hint="cost per messaging conversation"
            />
          </section>
        ) : (
          <p className="rounded-2xl border border-dashed border-[#E5EBF5] p-5 text-[13px] text-[#71819A] dark:border-slate-800 dark:text-slate-400">
            Bài viết này không chạy quảng cáo, nên không có dữ liệu chi tiêu,
            CPC hay chi phí mỗi tin nhắn.
          </p>
        )}

        <div className="flex items-center gap-2 pt-5">
          <Share2 className="h-3.5 w-3.5 text-[#A3B0C4] dark:text-[#B8C7DC]" aria-hidden="true" />
          <p className="text-[12px] text-[#A3B0C4] dark:text-[#B8C7DC]">
            Số liệu Insights cập nhật trễ tối đa 24 giờ so với thời gian thực.
          </p>
        </div>
      </div>
    </DashboardShell>
  );
}
