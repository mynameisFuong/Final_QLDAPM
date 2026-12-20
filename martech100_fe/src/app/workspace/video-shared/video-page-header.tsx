"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { videoUi } from "./video-tokens";

export type VideoBreadcrumbItem = {
  label: string;
  href?: string;
};

export function VideoPageHeader({
  breadcrumbs,
  title,
  description,
  badge,
  actions,
}: {
  breadcrumbs?: VideoBreadcrumbItem[];
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-col gap-3.5 xl:flex-row xl:items-end xl:justify-between">
      <div className="min-w-0">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className={`mb-1.5 flex flex-wrap items-center gap-1 text-xs font-medium ${videoUi.textMuted}`}
          >
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1">
                  {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />}
                  {crumb.href && !isLast ? (
                    <Link
                      href={crumb.href}
                      className="transition hover:text-[#2563EB] dark:hover:text-[#60A5FA]"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      aria-current={isLast ? "page" : undefined}
                      className={isLast ? videoUi.textSecondary : undefined}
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
          <h1
            className={`text-[24px] font-bold leading-tight tracking-[-0.03em] sm:text-[28px] ${videoUi.textPrimary}`}
          >
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className={`mt-1 max-w-2xl text-[13px] leading-5 ${videoUi.textSecondary}`}>
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 xl:w-auto xl:justify-end">
          {actions}
        </div>
      )}
    </header>
  );
}
