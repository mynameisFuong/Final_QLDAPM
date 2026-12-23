"use client";

import type { ComponentType, ReactNode } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Link2,
  MessageSquare,
  MoreHorizontal,
  PlugZap,
  X,
} from "lucide-react";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon" | "iconSm";

const BUTTON_BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-not-allowed disabled:opacity-55";

const BUTTON_VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-r from-[#0B84E8] to-[#2563EB] text-white shadow-[0_4px_14px_rgba(11,132,232,0.26)] hover:from-[#0972CB] hover:to-[#1D4ED8] dark:shadow-[0_4px_16px_rgba(14,165,233,0.28)]",
  secondary:
    "border border-app-border bg-app-surface text-app-ink hover:border-app-primary/40 hover:bg-app-muted dark:hover:border-sky-400/40 dark:hover:bg-white/[0.06]",
  ghost:
    "text-app-ink-muted hover:bg-app-muted hover:text-app-ink dark:hover:bg-white/[0.06]",
  danger:
    "border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/12 dark:text-rose-300 dark:hover:bg-rose-500/20",
};

const BUTTON_SIZE_CLASS: Record<ButtonSize, string> = {
  xs: "h-8 px-2.5 text-xs",
  sm: "h-9 px-3 text-[13px]",
  md: "h-10 px-4 text-[13.5px]",
  lg: "h-11 px-5 text-sm",
  icon: "h-10 w-10 p-0",
  iconSm: "h-9 w-9 p-0",
};

export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra?: string,
) {
  return [BUTTON_BASE, BUTTON_VARIANT_CLASS[variant], BUTTON_SIZE_CLASS[size], extra]
    .filter(Boolean)
    .join(" ");
}

export type ActionMenuItem = {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  disabled?: boolean;
  danger?: boolean;
};

export function ActionMenu({
  label,
  icon,
  items,
  align = "end",
  size = "sm",
  ariaLabel,
  className,
}: {
  label?: string;
  icon?: ReactNode;
  items: ActionMenuItem[];
  align?: "start" | "end";
  size?: "sm" | "xs";
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if ((target as Element)?.closest?.("[data-action-menu-popover='true']")) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const visibleItems = items.filter(Boolean);
  if (visibleItems.length === 0) return null;

  const isIconOnly = !label;
  const triggerClass =
    size === "xs"
      ? isIconOnly
        ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-surface text-app-ink-muted transition-colors hover:border-blue-300 hover:bg-app-muted hover:text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary dark:hover:border-blue-500/40 dark:hover:bg-white/[0.06]"
        : buttonClass("secondary", "xs", "rounded-lg")
      : isIconOnly
        ? buttonClass("secondary", "iconSm")
        : buttonClass("secondary", "sm");

  return (
    <div ref={wrapRef} className={`relative inline-flex shrink-0 ${className ?? ""}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel ?? label ?? "Thao tác khác"}
        title={ariaLabel ?? label ?? "Thao tác khác"}
        className={triggerClass}
      >
        {icon ?? <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />}
        {label && <span>{label}</span>}
      </button>
      {open && (
        <AnchoredPopover
          anchorRef={wrapRef}
          width={224}
          placement="bottom"
          align={align}
          role="menu"
          data-action-menu-popover="true"
          className="z-[90] rounded-xl border border-app-border bg-app-surface p-1.5 shadow-[0_14px_36px_rgba(15,23,42,0.16)] dark:shadow-[0_18px_44px_rgba(0,0,0,0.48)]"
        >
          <div className="flex flex-col gap-0.5">
            {visibleItems.map((item) => {
              const itemClass = `flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-app-primary disabled:cursor-not-allowed disabled:opacity-45 ${
                item.danger
                  ? "text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
                  : "text-app-ink hover:bg-app-muted dark:hover:bg-white/[0.06]"
              }`;
              if (item.href && !item.disabled) {
                if (item.external) {
                  return (
                    <a
                      key={item.label}
                      role="menuitem"
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpen(false);
                      }}
                      className={itemClass}
                    >
                      {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                      <span className="truncate">{item.label}</span>
                    </a>
                  );
                }
                return (
                  <Link
                    key={item.label}
                    role="menuitem"
                    href={item.href}
                    onClick={(event) => {
                      event.stopPropagation();
                      setOpen(false);
                    }}
                    className={itemClass}
                  >
                    {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              }
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    setOpen(false);
                    item.onClick?.();
                  }}
                  className={itemClass}
                >
                  {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

export type HubNavigationId =
  | "platforms"
  | "connections"
  | "notifications"
  | "app"
  | "admins"
  | "account"
  | "settings";

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

export function HubPageShell({
  activeItem,
  activeSubSection,
  title,
  description,
  icon: Icon,
  breadcrumbs,
  actions,
  maxWidth = "max-w-[1320px]",
  children,
}: {
  activeItem: HubNavigationId;
  activeSubSection?: string;
  title: string;
  description?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  maxWidth?: string;
  children: ReactNode;
}) {
  const crumbs: BreadcrumbItem[] = breadcrumbs ?? [
    { label: "Martech100", href: "/platforms" },
    { label: title },
  ];

  return (
    <div className="min-h-screen bg-transparent text-app-ink transition-colors lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <PlatformHubSidebar activeItem={activeItem} activeSubSection={activeSubSection} />
      <main id="main-content" className="min-w-0 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <div className={`mx-auto w-full ${maxWidth}`}>
          <nav
            aria-label="Breadcrumb"
            className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-medium text-app-ink-muted"
          >
            {crumbs.map((crumb, index) => {
              const isLast = index === crumbs.length - 1;
              return (
                <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                  {index > 0 && <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />}
                  {crumb.href && !isLast ? (
                    <Link href={crumb.href} className="inline-flex min-h-[26px] items-center transition hover:text-app-primary">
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

          <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-app-border bg-app-primary-soft text-app-primary-ink">
                <Icon className="h-5 w-5" aria-hidden={true} />
              </span>
              <div className="min-w-0">
                <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.018em] text-app-ink sm:text-[26px]">
                  {title}
                </h1>
                {description && (
                  <p className="mt-1 max-w-2xl text-[13.5px] leading-[1.55] text-app-ink-muted">
                    {description}
                  </p>
                )}
              </div>
            </div>
            {actions && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                {actions}
              </div>
            )}
          </header>

          {children}
        </div>
      </main>
    </div>
  );
}

export function WorkspaceConnectEmptyState({
  platform,
  title,
  description,
  ctaLabel,
  secondaryHref,
  secondaryLabel,
  steps,
}: {
  platform: "facebook" | "tiktok" | "youtube" | "zalo" | "all";
  title: string;
  description: string;
  ctaLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  steps?: string[];
}) {
  const connectHref =
    platform === "all"
      ? "/platforms/connections?platform=all"
      : `/platforms/connections?platform=${platform}&manage=${platform}`;

  return (
    <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-app-border bg-app-surface px-6 py-12 text-center shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-app-primary-soft text-app-primary-ink">
        <PlugZap className="h-7 w-7" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg font-bold tracking-[-0.02em] text-app-ink">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-6 text-app-ink-muted">{description}</p>
      {steps && steps.length > 0 && (
        <ol className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-app-ink-muted">
          {steps.map((step, index) => (
            <li
              key={step}
              className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-muted px-3 py-1.5"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-app-primary text-[10px] font-bold text-white">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Link href={connectHref} className={buttonClass("primary", "md")}>
          <Link2 className="h-4 w-4" aria-hidden="true" />
          {ctaLabel ?? "Kết nối tài khoản ngay"}
        </Link>
        {secondaryHref && secondaryLabel && (
          <Link href={secondaryHref} className={buttonClass("secondary", "md")}>
            {secondaryLabel}
          </Link>
        )}
      </div>
    </section>
  );
}

const QUICK_START_KEY = "martech100:quick-start-dismissed";
const quickStartListeners = new Set<() => void>();

function readQuickStartDismissed(): boolean {
  try {
    return window.localStorage.getItem(QUICK_START_KEY) === "true";
  } catch {
    return false;
  }
}

function subscribeQuickStart(listener: () => void) {
  quickStartListeners.add(listener);
  return () => quickStartListeners.delete(listener);
}

export function QuickStartChecklist({ connectedCount }: { connectedCount?: number }) {
  const dismissed = useSyncExternalStore(
    subscribeQuickStart,
    readQuickStartDismissed,
    () => true,
  );
  const [hiddenLocally, setHiddenLocally] = useState(false);

  if (dismissed || hiddenLocally) return null;

  const dismiss = () => {
    setHiddenLocally(true);
    try {
      window.localStorage.setItem(QUICK_START_KEY, "true");
    } catch {
      // ignore
    }
    quickStartListeners.forEach((listener) => listener());
  };

  const hasConnections = (connectedCount ?? 0) > 0;
  const steps = [
    {
      number: 1,
      title: "Kết nối kênh mạng xã hội",
      description: "Liên kết Facebook, Zalo, TikTok hoặc YouTube để bắt đầu đồng bộ.",
      href: "/platforms/connections?platform=all",
      cta: hasConnections ? "Quản lý kênh" : "Kết nối ngay",
      icon: Link2,
      done: hasConnections,
    },
    {
      number: 2,
      title: "Mở Hộp thư hợp nhất",
      description: "Trả lời tin nhắn khách hàng từ nhiều kênh tại cùng một nơi.",
      href: "/omnichannel",
      cta: "Mở Hộp thư",
      icon: MessageSquare,
      done: false,
    },
    {
      number: 3,
      title: "Đăng bài & xem báo cáo",
      description: "Soạn nội dung đa kênh và theo dõi hiệu suất dễ dàng.",
      href: "/omnichannel/reports",
      cta: "Xem báo cáo",
      icon: BarChart3,
      done: false,
    },
  ];

  return (
    <section
      aria-label="Hướng dẫn nhanh cho người mới"
      className="rounded-2xl border border-app-border bg-app-surface p-4 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:p-5"
    >
      <div className="mb-3.5 flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-app-primary-ink">
            Bắt đầu nhanh · 3 bước
          </p>
          <h2 className="mt-0.5 text-[15px] font-bold text-app-ink">
            Làm quen với Martech100 Control Center
          </h2>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Ẩn hướng dẫn bắt đầu nhanh"
          title="Ẩn hướng dẫn"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <Link
              key={step.number}
              href={step.href}
              className="group flex flex-col justify-between rounded-xl border border-app-border bg-app-canvas/60 p-3.5 transition hover:border-blue-300 hover:bg-app-primary-soft/50 dark:bg-app-muted/50 dark:hover:border-blue-500/40"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold ${
                      step.done
                        ? "bg-app-success-soft text-app-success"
                        : "bg-app-primary-soft text-app-primary-ink"
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      step.number
                    )}
                  </span>
                  <Icon className="h-4 w-4 text-app-ink-muted transition group-hover:text-app-primary-ink" aria-hidden="true" />
                </div>
                <p className="mt-2.5 text-[13.5px] font-semibold text-app-ink">{step.title}</p>
                <p className="mt-1 text-xs leading-5 text-app-ink-muted">{step.description}</p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-app-primary-ink">
                {step.cta}
                <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
