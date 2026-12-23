"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { inferHeaderPlatform, type PageHeaderPlatform } from "@/app/workspace/components/page-header";
import { videoUi } from "./video-tokens";

export type VideoBreadcrumbItem = {
  label: string;
  href?: string;
};

const VIDEO_PLATFORM_THEMES: Record<
  PageHeaderPlatform,
  { wash: string; orb: string; bar: string }
> = {
  youtube: {
    wash: "from-[#EF4444]/[0.08] via-[#F97316]/[0.025] to-transparent dark:from-[#EF4444]/[0.16] dark:via-[#DC2626]/[0.05] dark:to-transparent",
    orb: "bg-[#EF4444]/[0.08] dark:bg-[#EF4444]/[0.14]",
    bar: "from-[#DC2626] via-[#EF4444] to-[#FB7185]",
  },
  tiktok: {
    wash: "from-[#06B6D4]/[0.08] via-[#F43F5E]/[0.03] to-transparent dark:from-[#06B6D4]/[0.15] dark:via-[#F43F5E]/[0.07] dark:to-transparent",
    orb: "bg-[#06B6D4]/[0.09] dark:bg-[#06B6D4]/[0.14]",
    bar: "from-[#06B6D4] via-[#3B82F6] to-[#F43F5E]",
  },
  facebook: {
    wash: "from-[#1877F2]/[0.08] via-transparent to-transparent dark:from-[#1877F2]/[0.16] dark:via-transparent dark:to-transparent",
    orb: "bg-[#1877F2]/[0.08] dark:bg-[#1877F2]/[0.14]",
    bar: "from-[#1877F2] via-[#2563EB] to-[#60A5FA]",
  },
  zalo: {
    wash: "from-[#0068FF]/[0.08] via-transparent to-transparent dark:from-[#0068FF]/[0.16] dark:via-transparent dark:to-transparent",
    orb: "bg-[#0068FF]/[0.08] dark:bg-[#0068FF]/[0.14]",
    bar: "from-[#0068FF] via-[#3B82F6] to-[#38BDF8]",
  },
  omnichannel: {
    wash: "from-[#2563EB]/[0.08] via-[#6366F1]/[0.04] to-transparent dark:from-[#3B82F6]/[0.16] dark:via-[#6366F1]/[0.08] dark:to-transparent",
    orb: "bg-[#6366F1]/[0.08] dark:bg-[#6366F1]/[0.14]",
    bar: "from-[#1D4ED8] via-[#4F46E5] to-[#0EA5E9]",
  },
  neutral: {
    wash: "from-[#1D4ED8]/[0.06] via-transparent to-transparent dark:from-[#3B82F6]/[0.12] dark:via-transparent dark:to-transparent",
    orb: "bg-[#1D4ED8]/[0.06] dark:bg-[#3B82F6]/[0.12]",
    bar: "from-[#1D4ED8] via-[#2563EB] to-[#60A5FA]",
  },
};

export function VideoPageHeader({
  breadcrumbs,
  title,
  description,
  badge,
  actions,
  headingAs = "h1",
  platform,
}: {
  breadcrumbs?: VideoBreadcrumbItem[];
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  headingAs?: "h1" | "h2";
  platform?: PageHeaderPlatform;
}) {
  const Heading = headingAs;
  const resolvedPlatform =
    platform ?? (breadcrumbs ? inferHeaderPlatform(breadcrumbs) : "neutral");
  const theme = VIDEO_PLATFORM_THEMES[resolvedPlatform];
  const isHero = headingAs === "h1";

  const content = (
    <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      <div className="min-w-0 flex-1">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className={`mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium ${videoUi.textMuted}`}
          >
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                  {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />}
                  {crumb.href && !isLast ? (
                    <Link
                      href={crumb.href}
                      className="inline-flex min-h-[26px] items-center py-0.5 transition hover:text-app-primary"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      aria-current={isLast ? "page" : undefined}
                      className={isLast ? "font-semibold text-app-ink" : undefined}
                    >
                      {crumb.label}
                    </span>
                  )}
                </span>
              );
            })}
          </nav>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <Heading
            className={`${
              isHero
                ? "text-[22px] sm:text-[26px] leading-[1.22] tracking-[-0.025em]"
                : "text-[18px] sm:text-[20px] leading-[1.3] tracking-[-0.018em]"
            } font-bold ${videoUi.textPrimary}`}
          >
            {title}
          </Heading>
          {badge}
        </div>
        {description && (
          <p className={`mt-1 max-w-2xl text-[13.5px] leading-[1.52] ${videoUi.textSecondary}`}>
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 xl:w-auto xl:justify-end">
          {actions}
        </div>
      )}
    </div>
  );

  if (!isHero) {
    return <header className="mb-4">{content}</header>;
  }

  return (
    <header className="relative z-20 mb-5 rounded-2xl border border-app-border bg-app-surface px-5 py-4 shadow-[0_4px_20px_rgba(15,23,42,0.04)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)] sm:px-6 sm:py-5">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
      >
        <div className={`absolute inset-y-0 left-0 w-1 bg-gradient-to-b ${theme.bar}`} />
        <div className={`absolute inset-0 bg-gradient-to-br ${theme.wash}`} />
        <div className={`absolute -right-12 -top-14 h-36 w-56 rounded-full blur-3xl ${theme.orb}`} />
      </div>
      {content}
    </header>
  );
}
