import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type PageBreadcrumbItem = {
  label: string;
  href?: string;
};

export function PageHeader({
  title,
  description,
  eyebrow,
  breadcrumbs,
  badge,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: PageBreadcrumbItem[];
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  const crumbs: PageBreadcrumbItem[] =
    breadcrumbs && breadcrumbs.length > 0
      ? breadcrumbs
      : eyebrow
        ? [{ label: "Martech100", href: "/platforms" }, { label: eyebrow }]
        : [{ label: "Martech100", href: "/platforms" }, { label: title }];

  return (
    <header className="dashboard-reveal flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <nav
          aria-label="Breadcrumb"
          className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-app-ink-muted"
        >
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                {index > 0 && <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />}
                {crumb.href && !isLast ? (
                  <Link href={crumb.href} className="inline-flex min-h-[26px] items-center py-0.5 transition hover:text-app-primary">
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? "page" : undefined}
                    className={isLast ? "truncate font-semibold text-app-ink" : "truncate"}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.018em] text-app-ink sm:text-[26px]">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="mt-1.5 max-w-3xl text-[13.5px] leading-[1.55] text-app-ink-muted">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {actions}
        </div>
      )}
    </header>
  );
}
