import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type PageBreadcrumbItem = {
  label: string;
  href?: string;
};

export type PageHeaderPlatform =
  | "zalo"
  | "facebook"
  | "tiktok"
  | "youtube"
  | "omnichannel"
  | "neutral";

const PLATFORM_THEMES: Record<
  PageHeaderPlatform,
  {
    wash: string;
    orb: string;
    bar: string;
    iconBox: string;
  }
> = {
  zalo: {
    wash: "from-[#0068FF]/[0.08] via-[#3B82F6]/[0.03] to-transparent dark:from-[#0068FF]/[0.18] dark:via-[#1D4ED8]/[0.06] dark:to-transparent",
    orb: "bg-[#0068FF]/[0.08] dark:bg-[#0068FF]/[0.16]",
    bar: "from-[#0068FF] via-[#3B82F6] to-[#38BDF8]",
    iconBox:
      "border-[#BFDBFE] bg-[#EBF3FF] text-[#0068FF] shadow-[0_6px_16px_rgba(0,104,255,0.12)] dark:border-[#3B82F6]/30 dark:bg-[#0068FF]/18 dark:text-[#7CC4FF]",
  },
  facebook: {
    wash: "from-[#1877F2]/[0.08] via-[#2563EB]/[0.03] to-transparent dark:from-[#1877F2]/[0.18] dark:via-[#2563EB]/[0.06] dark:to-transparent",
    orb: "bg-[#1877F2]/[0.08] dark:bg-[#1877F2]/[0.16]",
    bar: "from-[#1877F2] via-[#2563EB] to-[#60A5FA]",
    iconBox:
      "border-[#BFDBFE] bg-[#EBF3FF] text-[#1877F2] shadow-[0_6px_16px_rgba(24,119,242,0.12)] dark:border-[#3B82F6]/30 dark:bg-[#1877F2]/18 dark:text-[#8DBBFF]",
  },
  tiktok: {
    wash: "from-[#06B6D4]/[0.08] via-[#F43F5E]/[0.03] to-transparent dark:from-[#06B6D4]/[0.15] dark:via-[#F43F5E]/[0.07] dark:to-transparent",
    orb: "bg-[#06B6D4]/[0.09] dark:bg-[#06B6D4]/[0.14]",
    bar: "from-[#06B6D4] via-[#3B82F6] to-[#F43F5E]",
    iconBox:
      "border-[#CFFAFE] bg-[#ECFEFF] text-[#0E7490] shadow-[0_6px_16px_rgba(6,182,212,0.12)] dark:border-[#22D3EE]/30 dark:bg-[#06B6D4]/15 dark:text-[#67E8F9]",
  },
  youtube: {
    wash: "from-[#EF4444]/[0.08] via-[#F97316]/[0.025] to-transparent dark:from-[#EF4444]/[0.16] dark:via-[#DC2626]/[0.05] dark:to-transparent",
    orb: "bg-[#EF4444]/[0.07] dark:bg-[#EF4444]/[0.13]",
    bar: "from-[#DC2626] via-[#EF4444] to-[#FB7185]",
    iconBox:
      "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] shadow-[0_6px_16px_rgba(220,38,38,0.12)] dark:border-[#EF4444]/30 dark:bg-[#EF4444]/15 dark:text-[#FCA5A5]",
  },
  omnichannel: {
    wash: "from-[#2563EB]/[0.08] via-[#6366F1]/[0.04] to-transparent dark:from-[#3B82F6]/[0.18] dark:via-[#6366F1]/[0.09] dark:to-transparent",
    orb: "bg-[#6366F1]/[0.08] dark:bg-[#6366F1]/[0.15]",
    bar: "from-[#1D4ED8] via-[#4F46E5] to-[#0EA5E9]",
    iconBox:
      "border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3] shadow-[0_6px_16px_rgba(79,70,229,0.12)] dark:border-[#6366F1]/30 dark:bg-[#6366F1]/18 dark:text-[#A5B4FC]",
  },
  neutral: {
    wash: "from-[#1D4ED8]/[0.06] via-transparent to-transparent dark:from-[#3B82F6]/[0.12] dark:via-transparent dark:to-transparent",
    orb: "bg-[#1D4ED8]/[0.06] dark:bg-[#3B82F6]/[0.12]",
    bar: "from-[#1D4ED8] via-[#2563EB] to-[#60A5FA]",
    iconBox:
      "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] shadow-[0_6px_16px_rgba(29,78,216,0.1)] dark:border-[#3B82F6]/30 dark:bg-[#3B82F6]/15 dark:text-[#93C5FD]",
  },
};

export function inferHeaderPlatform(crumbs: PageBreadcrumbItem[]): PageHeaderPlatform {
  const joined = crumbs.map((c) => c.label.toLowerCase()).join(" ");
  if (joined.includes("zalo")) return "zalo";
  if (joined.includes("facebook")) return "facebook";
  if (joined.includes("tiktok")) return "tiktok";
  if (joined.includes("youtube")) return "youtube";
  if (joined.includes("all channels") || joined.includes("đa kênh")) return "omnichannel";
  return "neutral";
}

export function PageHeader({
  title,
  description,
  eyebrow,
  breadcrumbs,
  badge,
  actions,
  platform,
  icon,
  meta,
  className = "",
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  breadcrumbs?: PageBreadcrumbItem[];
  badge?: ReactNode;
  actions?: ReactNode;
  platform?: PageHeaderPlatform;
  icon?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  const crumbs: PageBreadcrumbItem[] =
    breadcrumbs && breadcrumbs.length > 0
      ? breadcrumbs
      : eyebrow
        ? [{ label: "Martech100", href: "/platforms" }, { label: eyebrow }]
        : [{ label: "Martech100", href: "/platforms" }, { label: title }];

  const resolvedPlatform = platform ?? inferHeaderPlatform(crumbs);
  const theme = PLATFORM_THEMES[resolvedPlatform];

  return (
    <header
      className={`dashboard-reveal relative z-20 rounded-2xl border border-app-border bg-app-surface px-5 py-4 shadow-[0_4px_20px_rgba(15,23,42,0.04)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.28)] sm:px-6 sm:py-5 ${className}`}
    >
      {/* Keep ambient decorations inside an isolated clipped layer so dropdowns inside actions never clip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
      >
        <div className={`absolute inset-y-0 left-0 w-1 bg-gradient-to-b ${theme.bar}`} />
        <div className={`absolute inset-0 bg-gradient-to-br ${theme.wash}`} />
        <div className={`absolute -right-12 -top-14 h-36 w-56 rounded-full blur-3xl ${theme.orb}`} />
      </div>

      <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex-1">
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-app-ink-muted"
          >
            {crumbs.map((crumb, index) => {
              const isLast = index === crumbs.length - 1;
              return (
                <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                  {index > 0 && (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                  )}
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
                      className={isLast ? "truncate font-semibold text-app-ink" : "truncate"}
                    >
                      {crumb.label}
                    </span>
                  )}
                </span>
              );
            })}
          </nav>

          <div className="flex items-start gap-3.5">
            {icon && (
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${theme.iconBox}`}
              >
                {icon}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-bold leading-[1.22] tracking-[-0.025em] text-app-ink sm:text-[26px]">
                  {title}
                </h1>
                {badge}
              </div>
              {description && (
                <p className="mt-1 max-w-2xl text-[13.5px] leading-[1.52] text-app-ink-muted">
                  {description}
                </p>
              )}
              {meta && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {meta}
                </div>
              )}
            </div>
          </div>
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 xl:justify-end">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
