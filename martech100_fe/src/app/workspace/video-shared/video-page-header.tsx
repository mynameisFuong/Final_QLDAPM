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
  headingAs = "h1",
}: {
  breadcrumbs?: VideoBreadcrumbItem[];
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  headingAs?: "h1" | "h2";
}) {
  const Heading = headingAs;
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
                      className="inline-flex min-h-[26px] items-center py-0.5 transition hover:text-app-primary"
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
          <Heading
            className={`text-[24px] font-bold leading-[1.25] tracking-[-0.018em] sm:text-[26px] ${videoUi.textPrimary}`}
          >
            {title}
          </Heading>
          {badge}
        </div>
        {description && (
          <p className={`mt-1.5 max-w-2xl text-[13.5px] leading-[1.55] ${videoUi.textSecondary}`}>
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
