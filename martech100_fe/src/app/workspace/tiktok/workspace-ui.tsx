"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  VideoChannelCard,
  VideoPageHeader,
  VideoPeriodFilter,
  VideoStatCard,
  VideoStatGrid,
  VideoViewToggle,
  videoUi,
  type VideoPeriodValue,
} from "@/app/workspace/video-shared";

export {
  VideoChannelCard,
  VideoPageHeader,
  VideoPeriodFilter,
  VideoStatCard,
  VideoStatGrid,
  VideoViewToggle,
  videoUi,
  type VideoPeriodValue,
};

export const videoPanel = `${videoUi.card} p-5`;
export const videoControl = `${videoUi.input} h-9 min-w-0 px-3 text-xs font-medium`;
export const videoButton = `${videoUi.secondaryButton} h-9`;
export type VideoPeriod = "7" | "30" | "90" | "custom";

export function formatTikTokError(raw: string | null | undefined): string {
  if (!raw) return "";
  if (/forbidden|403|không có quyền/i.test(raw)) {
    return "Tài khoản của bạn chưa được cấp quyền truy cập dữ liệu TikTok của tổ chức. Liên hệ Quản trị viên hoặc kiểm tra kết nối kênh.";
  }
  return raw;
}

export function TikTokPageHeader({
  page,
  actions,
  hideBreadcrumbs = false,
}: {
  page: "reports" | "growth" | "videos" | "posts" | "comments" | "accounts";
  actions?: ReactNode;
  hideBreadcrumbs?: boolean;
}) {
  const t = useTranslations("workspaceTiktok.unified");
  return (
    <VideoPageHeader
      breadcrumbs={
        hideBreadcrumbs
          ? undefined
          : [
              { label: "Martech100", href: "/platforms" },
              { label: "TikTok", href: "/workspace/tiktok/reports" },
              { label: t(page) },
            ]
      }
      title={t(`${page}Title`)}
      description={t(`${page}Description`)}
      actions={actions}
      headingAs={hideBreadcrumbs ? "h2" : "h1"}
    />
  );
}

export function TikTokPeriodFilter({
  period,
  from,
  to,
  onPeriod,
  onFrom,
  onTo,
}: {
  period: VideoPeriod;
  from: string;
  to: string;
  onPeriod: (value: VideoPeriod) => void;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  const t = useTranslations("workspaceTiktok.unified");
  return (
    <VideoPeriodFilter
      period={period}
      from={from}
      to={to}
      onPeriodChange={(next) => {
        if (next !== "all") onPeriod(next);
      }}
      onFromChange={onFrom}
      onToChange={onTo}
      labels={{
        ariaLabel: t("period"),
        days7: t("days", { count: 7 }),
        days30: t("days", { count: 30 }),
        days90: t("days", { count: 90 }),
        custom: t("custom"),
        from: t("from"),
        to: t("to"),
      }}
    />
  );
}
