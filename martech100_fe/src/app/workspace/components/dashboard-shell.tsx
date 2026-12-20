"use client";

import type { ComponentType, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import {
  LuArrowRight,
  LuBuilding2,
  LuChartNoAxesColumn,
  LuChevronDown,
  LuChevronsLeft,
  LuChevronsRight,
  LuCircleHelp,
  LuFlag,
  LuHouse,
  LuLogOut,
  LuMenu,
  LuMessageCircle,
  LuMessageSquareText,
  LuMoon,
  LuNewspaper,
  LuSearch,
  LuSun,
} from "react-icons/lu";
import { useTheme } from "../../theme";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { useModalFocus } from "@/app/components/use-modal-focus";
import { useDismiss } from "@/app/workspace/facebook/inbox/chat-popover";
import { useAuth } from "@/context/AuthContext";
import { useOrganization } from "@/context/OrganizationContext";
import { updatePreferences } from "@/services/settingsService";
import { NotificationBell } from "./notification-bell";
import { PlatformSwitcher } from "@/app/platforms/components/platform-switcher";
import {
  WorkspaceHeader,
  WorkspaceLayout,
  WorkspaceSidebar,
} from "@/app/workspace/components";
import {
  workspaceNav,
  type WorkspaceNavId,
  type WorkspaceNavItem,
  type WorkspacePlatform,
} from "@/app/workspace/workspace-nav";

type DashboardShellProps = {
  children: ReactNode;
  platform?: WorkspacePlatform;
  activeItem: WorkspaceNavId;
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  /** Hide the global search when a workspace owns a more contextual search surface. */
  showSearch?: boolean;
  mobileTitle?: string;
  /** Shows the "Kết nối" call-to-action card at the bottom of the sidebar. */
  showUpgradeCard?: boolean;
  /** Optional count badges for sidebar items, keyed by navigation id. */
  navBadges?: Partial<Record<string, number>>;
};

const SIDEBAR_COLLAPSED_STORAGE_KEY = "martech100:sidebar-collapsed";

// Nguồn sự thật cho trạng thái thu gọn sống ngoài React (sessionStorage), nên ta
// đọc/ghi nó qua useSyncExternalStore thay vì useState + useEffect: cách đó từng
// gây "setState trong effect" (cascading render) và một lần thử dùng initializer
// đọc thẳng sessionStorage còn tệ hơn — React coi đó là hydration mismatch thật sự
// và vứt bỏ, dựng lại cả cây DOM phía client, tạo ra đúng hiệu ứng giật ban đầu.
// useSyncExternalStore có getServerSnapshot riêng nên hydrate khớp HTML server
// (luôn "mở rộng"), rồi tự đồng bộ sang giá trị client ngay trước khi vẽ frame đầu.
let sidebarCollapsedCache: boolean | null = null;
const sidebarCollapsedListeners = new Set<() => void>();

function readSidebarCollapsed(): boolean {
  if (sidebarCollapsedCache !== null) return sidebarCollapsedCache;
  try {
    sidebarCollapsedCache = window.sessionStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    sidebarCollapsedCache = false;
  }
  return sidebarCollapsedCache;
}

function writeSidebarCollapsed(next: boolean) {
  sidebarCollapsedCache = next;
  try {
    window.sessionStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
  } catch {
    // ignore
  }
  sidebarCollapsedListeners.forEach((listener) => listener());
}

function subscribeSidebarCollapsed(listener: () => void) {
  sidebarCollapsedListeners.add(listener);
  return () => sidebarCollapsedListeners.delete(listener);
}

function getSidebarCollapsedServerSnapshot() {
  return false;
}

type NavigationItem = {
  id: string;
  label: string;
  href?: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  badgeTone?: "blue" | "rose";
};

const platformNames: Record<WorkspacePlatform, string> = {
  omnichannel: "All Channels",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  zalo: "Zalo",
};

type WorkspaceSearchResult = { href: string; title: string; path: string; keywords: string };

const workspaceSearchIndex: WorkspaceSearchResult[] = Object.entries(workspaceNav).flatMap(
  ([platform, items]) => items.flatMap((item) => {
    if (!item.href) return [];
    const platformName = platformNames[platform as WorkspacePlatform];
    return [{
      href: item.href,
      title: `${item.label} ${platformName}`,
      path: item.href,
      keywords: `${item.label} ${platformName} ${item.href.replaceAll("/", " ")}`.toLocaleLowerCase("vi"),
    }];
  }),
);

function WorkspaceSearch({ value, onChange, placeholder, inputRef, autoFocus, onNavigate }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const resultsId = useId();
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const query = value.trim().toLocaleLowerCase("vi");
  const results = useMemo(() => {
    if (!query) return [];
    const terms = query.split(/\s+/).filter(Boolean);
    return workspaceSearchIndex.filter((item) => terms.every((term) => item.keywords.includes(term))).slice(0, 6);
  }, [query]);
  const open = focused && query.length > 0;
  const navigate = (result: WorkspaceSearchResult) => {
    setFocused(false);
    onNavigate?.();
    router.push(result.href);
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="relative block">
        <span className="sr-only">Tìm trang trong workspace</span>
        <LuSearch aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#8190A8] dark:text-[#9AA8BF]" />
        <input ref={inputRef} autoFocus={autoFocus} type="search" value={value}
          onFocus={() => setFocused(true)}
          onBlur={(event) => { if (!containerRef.current?.contains(event.relatedTarget as Node)) setFocused(false); }}
          onChange={(event) => { onChange(event.target.value); setActiveIndex(0); }}
          onKeyDown={(event) => {
            if (!open) return;
            if (event.key === "ArrowDown" && results.length) { event.preventDefault(); setActiveIndex((index) => (index + 1) % results.length); }
            else if (event.key === "ArrowUp" && results.length) { event.preventDefault(); setActiveIndex((index) => (index - 1 + results.length) % results.length); }
            else if (event.key === "Enter" && results[activeIndex]) { event.preventDefault(); navigate(results[activeIndex]); }
            else if (event.key === "Escape") { setFocused(false); event.currentTarget.blur(); }
          }}
          placeholder={placeholder} role="combobox" aria-expanded={open} aria-autocomplete="list" aria-controls={resultsId}
          className="h-11 w-full rounded-xl border border-[#DCE4F0] bg-white pl-12 pr-20 text-[15px] text-[#17243D] shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition placeholder:text-[#8A97AD] focus:border-[#8DB6FB] focus:ring-4 focus:ring-[#1877F2]/10 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]/80 dark:text-slate-100 dark:shadow-none dark:placeholder:text-[#8C9AB3] dark:focus:border-[#2F74E8] dark:focus:ring-[#1877F2]/15" />
        <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">Ctrl K</kbd>
      </label>
      {open && <div id={resultsId} role="listbox" className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-[#DCE4F0] bg-white p-1.5 shadow-[0_16px_36px_rgba(15,23,42,0.16)] dark:border-slate-700 dark:bg-[#0B1628]">
        {results.length ? results.map((result, index) => (
          <button key={result.href} type="button" role="option" aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => navigate(result)}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${index === activeIndex ? "bg-[#EEF4FF] dark:bg-[#1877F2]/15" : "hover:bg-slate-50 dark:hover:bg-white/5"}`}>
            <LuSearch aria-hidden="true" className="h-4 w-4 shrink-0 text-[#71819A]" />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#17243D] dark:text-white">{result.title}</span><span className="mt-0.5 block truncate text-xs text-[#71819A] dark:text-[#9AA8BF]">{result.path}</span></span>
            <LuArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#8290A8]" />
          </button>
        )) : <p className="px-3 py-3 text-sm text-[#71819A] dark:text-[#9AA8BF]">Không tìm thấy trang phù hợp.</p>}
      </div>}
    </div>
  );
}

// Items, routes and order come from workspaceNav (per platform); these only
// restyle the shared ids with the sidebar's icon set, labels and badge colors.
const navigationIcons: Partial<Record<string, NavigationItem["icon"]>> = {
  overview: LuHouse,
  fanpage: LuFlag,
  inbox: LuMessageCircle,
  "omnichannel-inbox": LuMessageCircle,
  "omnichannel-posts": LuNewspaper,
  "omnichannel-reports": LuChartNoAxesColumn,
  posts: LuNewspaper,
  comments: LuMessageSquareText,
  reports: LuChartNoAxesColumn,
};

const navigationLabelKeys: Partial<Record<string, string>> = {
  overview: "overviewLabel",
  fanpage: "fanpageLabel",
  inbox: "inboxLabel",
  posts: "postsLabel",
};

const navigationBadgeTones: Partial<Record<string, NavigationItem["badgeTone"]>> = {
  inbox: "blue",
  "omnichannel-inbox": "blue",
  comments: "rose",
};

const secondaryNavigationIds = new Set(["integrations", "settings", "install-workspace", "page-access"]);

function toNavigationItem(
  item: WorkspaceNavItem,
  t: (key: string) => string,
): NavigationItem {
  const labelKey = navigationLabelKeys[item.id];
  return {
    id: item.id,
    label: labelKey ? t(labelKey) : item.label,
    href: item.href,
    icon: navigationIcons[item.id] ?? item.icon,
    badgeTone: navigationBadgeTones[item.id],
  };
}

const iconButtonClass =
  "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#4A5B76] transition-colors hover:bg-[#EEF2F8] hover:text-[#17243D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] disabled:cursor-not-allowed disabled:hover:bg-transparent dark:text-[#C3CDDD] dark:hover:bg-white/[0.06] dark:hover:text-white dark:disabled:hover:bg-transparent";

/**
 * Martech100 mark with per-instance gradient ids. The shell renders the
 * sidebar twice (desktop + mobile drawer); shared SVG ids would make the
 * drawer copy point at gradients inside the hidden desktop sidebar.
 */
function BrandMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const left = `brand-a-${id}`;
  const right = `brand-b-${id}`;
  return (
    <svg aria-hidden="true" viewBox="0 0 42 32" fill="none" className={className}>
      <defs>
        <linearGradient id={left} x1="2" y1="28" x2="21" y2="4">
          <stop stopColor="#2563EB" />
          <stop offset="1" stopColor="#60A5FA" />
        </linearGradient>
        <linearGradient id={right} x1="21" y1="4" x2="40" y2="28">
          <stop stopColor="#1D4ED8" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <path d="M3 26 8.2 7.8c.9-3 5-3.4 6.5-.7L21 18.4l-4.4 8.1-4.5-9.1-2.4 9.2A3.5 3.5 0 0 1 3 26Z" fill={`url(#${left})`} />
      <path
        d="m21 18.4 6.3-11.3c1.5-2.7 5.6-2.3 6.5.7L39 26a3.5 3.5 0 0 1-6.7.6l-2.4-9.2-4.5 9.1c-1.4 2.9-5.6 2.9-7 0l-1.8-3.6 4.4-4.5Z"
        fill={`url(#${right})`}
      />
    </svg>
  );
}

function roleLabel(role: string | undefined, t: (key: string) => string) {
  if (!role) return "";
  return role.toLowerCase() === "admin" ? t("roleAdmin") : role;
}

function formatBadge(count: number) {
  return count > 99 ? "99+" : String(count);
}

function NavigationLink({
  item,
  collapsed,
  isCurrent,
  badge,
}: {
  item: NavigationItem;
  collapsed: boolean;
  isCurrent: boolean;
  badge: number;
}) {
  const t = useTranslations("channels.dashboardShell");
  const Icon = item.icon;
  const showBadge = badge > 0;
  const badgeClass =
    item.badgeTone === "rose"
      ? "bg-[#F43F5E] text-white shadow-[0_4px_12px_rgba(244,63,94,0.35)]"
      : "bg-[#1877F2] text-white shadow-[0_4px_12px_rgba(24,119,242,0.35)]";

  const className = `group relative flex h-[50px] w-full items-center justify-center rounded-xl border text-[16px] font-medium transition-all duration-300 ${
    collapsed ? "gap-0 px-0" : "gap-[26px] px-[15px]"
  } ${
    isCurrent
      ? "border-[#B7CFFB] bg-[#EAF2FF] text-[#1462D6] shadow-[0_6px_18px_rgba(24,119,242,0.12)] dark:border-[#2F74E8]/80 dark:bg-[#15398A]/60 dark:text-white dark:shadow-[0_0_0_1px_rgba(47,116,232,0.12),0_8px_24px_rgba(24,119,242,0.22)]"
      : item.href
        ? "border-transparent text-[#3F5070] hover:bg-[#EEF2F8] hover:text-[#17243D] dark:text-[#D3DBE8] dark:hover:bg-white/[0.05] dark:hover:text-white"
        : "cursor-not-allowed border-transparent text-[#3F5070]/60 dark:text-[#D3DBE8]/55"
  }`;

  const content = (
    <>
      <Icon
        aria-hidden="true"
        strokeWidth={1.8}
        className={`h-[22px] w-[22px] shrink-0 ${
          isCurrent ? "text-[#1877F2] dark:text-[#8DB9FF]" : ""
        }`}
      />
      <span
        className={`min-w-0 flex-1 truncate text-left transition-[max-width,opacity] duration-300 ${
          collapsed ? "max-w-0 opacity-0" : "max-w-[220px] opacity-100"
        }`}
      >
        {item.label}
      </span>
      {showBadge &&
        (collapsed ? (
          <span
            className={`absolute right-2.5 top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-semibold ${badgeClass}`}
          >
            {formatBadge(badge)}
          </span>
        ) : (
          <span
            className={`flex h-6 min-w-[34px] shrink-0 items-center justify-center rounded-full px-2.5 text-[12.5px] font-semibold leading-none tabular-nums ${badgeClass}`}
          >
            {formatBadge(badge)}
          </span>
        ))}
    </>
  );

  if (item.href) {
    return (
      <Link
        href={item.href}
        aria-current={isCurrent ? "page" : undefined}
        className={`${className} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2]`}
        title={collapsed ? item.label : undefined}
      >
        {content}
      </Link>
    );
  }

  return (
    <button type="button" disabled className={className} title={t("notImplementedTitle", { label: item.label })}>
      {content}
    </button>
  );
}

function SidebarContent({
  collapsed,
  platform,
  activeItem,
  navigation,
  showUpgradeCard,
  navBadges,
  onToggleCollapse,
}: {
  collapsed: boolean;
  platform?: WorkspacePlatform;
  activeItem: WorkspaceNavId;
  navigation: readonly WorkspaceNavItem[];
  showUpgradeCard: boolean;
  navBadges?: DashboardShellProps["navBadges"];
  onToggleCollapse?: () => void;
}) {
  const t = useTranslations("channels.dashboardShell");
  const navigationItems: NavigationItem[] = navigation.map((item) =>
    toNavigationItem(item, t),
  );
  const primaryNavigation = navigationItems.filter((item) => !secondaryNavigationIds.has(item.id));
  const secondaryNavigation = navigationItems.filter((item) => secondaryNavigationIds.has(item.id));

  const renderItems = (items: NavigationItem[]) =>
    items.map((item) => (
      <li key={item.id}>
        <NavigationLink
          item={item}
          collapsed={collapsed}
          isCurrent={item.id === activeItem}
          badge={navBadges?.[item.id] ?? 0}
        />
      </li>
    ));

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden bg-[radial-gradient(120%_42%_at_0%_100%,rgba(37,99,235,0.07),transparent_70%)] dark:bg-[radial-gradient(130%_44%_at_0%_100%,rgba(30,94,230,0.30),rgba(20,60,160,0.10)_45%,transparent_75%)]"
      />

      <div
        className={`relative flex h-[72px] shrink-0 items-center transition-[padding] duration-300 ${
          collapsed ? "px-3" : "px-6"
        }`}
      >
        <Link
          href="/platforms"
          className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1877F2]"
          aria-label={t("brandAriaLabel")}
        >
          <BrandMark className="h-8 w-11 shrink-0" />
          <span
            className={`truncate text-[26px] font-bold leading-none tracking-[-0.03em] text-[#17243D] transition-[max-width,opacity] duration-300 dark:text-white ${
              collapsed ? "max-w-0 opacity-0" : "max-w-[200px] opacity-100"
            }`}
          >
            Martech100
          </span>
        </Link>
      </div>

      {onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? t("expandNav") : t("collapseNav")}
          aria-label={collapsed ? t("expandNav") : t("collapseNav")}
          className="absolute -right-3 top-[24px] z-10 flex h-6 w-6 items-center justify-center rounded-full border border-[#DCE6F5] bg-white text-[#71819A] shadow-sm transition-[color,border-color,opacity] pointer-fine:opacity-0 pointer-fine:group-hover/sidebar:opacity-100 pointer-fine:focus-visible:opacity-100 hover:border-[#B9D2FF] hover:text-[#1877F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:border-[rgba(120,160,220,0.22)] dark:bg-[#0D1A2E] dark:text-[#AEB9CC] dark:hover:border-[#2F74E8] dark:hover:text-white"
        >
          {collapsed ? (
            <LuChevronsRight aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <LuChevronsLeft aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </button>
      )}

      <div className="relative mt-2">
        <PlatformSwitcher collapsed={collapsed} current={platform} />
      </div>

      <nav
        aria-label={t("mainNavAriaLabel")}
        className={`relative min-h-0 flex-1 overflow-y-auto pb-4 pt-2 ${collapsed ? "px-4" : "px-5"}`}
      >
        <ul className="space-y-1.5">{renderItems(primaryNavigation)}</ul>
        {secondaryNavigation.length > 0 && (
          <>
            <div className="mx-1.5 my-5 h-px bg-[#E3E9F2] dark:bg-[rgba(120,160,220,0.14)]" />
            <ul className="space-y-1.5">{renderItems(secondaryNavigation)}</ul>
          </>
        )}
      </nav>

      {showUpgradeCard && !collapsed && (
        <div className="relative px-5 pb-6">
          <Link
            href="/workspace/facebook/integrations"
            className="group flex items-center gap-3 rounded-2xl px-4 py-3.5 transition-colors hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:hover:bg-white/[0.04]"
          >
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block text-[15px] font-medium text-[#3F5070] dark:text-[#C9D3E3]">{t("upgradeCardLabel")}</span>
              <span className="mt-1 block text-[16px] font-medium text-[#1877F2] dark:text-[#6EA8FF]">
                {t("upgradeCardTitle")}
              </span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#CFDDF3] bg-white text-[#3F5070] transition group-hover:border-[#1877F2] group-hover:text-[#1877F2] dark:border-[rgba(120,160,220,0.24)] dark:bg-[#0B1628]/80 dark:text-[#D3DBE8] dark:group-hover:border-[#2F74E8] dark:group-hover:text-white">
              <LuArrowRight aria-hidden="true" className="h-[18px] w-[18px]" />
            </span>
          </Link>
        </div>
      )}
    </>
  );
}

/** Only renders once the user belongs to more than one organization — a single-org user never needs this. */
function OrgSwitcher() {
  const { organizations, activeOrg, setActiveOrgId } = useOrganization();
  const t = useTranslations("channels.dashboardShell");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  if (organizations.length <= 1) return null;

  return (
    <div ref={containerRef} className="relative hidden sm:block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("orgAriaLabel", { name: activeOrg?.organization.name ?? t("chooseOrg") })}
        className="flex h-10 max-w-[200px] items-center gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3 text-left transition hover:border-[#B9D2FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]/80 dark:hover:border-[rgba(120,160,220,0.3)]"
      >
        <LuBuilding2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#71819A] dark:text-[#AEB9CC]" />
        <span className="truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
          {activeOrg?.organization.name ?? t("chooseOrg")}
        </span>
        <LuChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-[#71819A] transition-transform dark:text-[#AEB9CC] ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          {organizations.map((entry) => {
            const isCurrent = entry.organization.id === activeOrg?.organization.id;
            return (
              <button
                key={entry.organization.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveOrgId(entry.organization.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition ${
                  isCurrent
                    ? "bg-[#EEF4FF] font-semibold text-[#1565D8] dark:bg-[#1877F2]/15 dark:text-[#CFE0FF]"
                    : "text-[#354B6B] hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5"
                }`}
              >
                <span className="flex-1 truncate">{entry.organization.name}</span>
                <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-slate-500">
                  {entry.role === "ADMIN" ? "Admin" : t("memberRole")}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const t = useTranslations("channels.dashboardShell");
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const displayName = user?.name || user?.username || t("loadingShort");
  const initial = (user?.name || user?.username || "?").charAt(0).toUpperCase();
  const role = roleLabel(user?.role, t);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("accountAriaLabel", { name: displayName })}
        className="flex h-12 items-center gap-3 rounded-xl py-1 pl-1 pr-1.5 text-left transition-colors hover:bg-[#EEF2F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:hover:bg-white/[0.05] md:pr-2"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3B8BFF] to-[#1653C9] text-[16px] font-semibold text-white ring-2 ring-white dark:ring-[#0F1B2E]">
          {initial}
        </span>
        <span className="hidden min-w-0 max-w-[180px] leading-tight md:block">
          <span className="block truncate text-[16px] font-semibold text-[#17243D] dark:text-white">{displayName}</span>
          {role && (
            <span className="mt-1 block truncate text-[13px] text-[#71819A] dark:text-[#AEB9CC]">{role}</span>
          )}
        </span>
        <LuChevronDown
          aria-hidden="true"
          className={`hidden h-[18px] w-[18px] shrink-0 text-[#71819A] transition-transform sm:block dark:text-[#C3CDDD] md:ml-3 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={240} placement="bottom" align="end"
          role="menu"
          className="overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          <div className="px-3 pb-2.5 pt-2">
            <p className="truncate text-[14px] font-semibold text-[#17243D] dark:text-white">{displayName}</p>
            <p className="mt-0.5 truncate text-[12px] text-[#71819A] dark:text-[#AEB9CC]">
              {[user?.username, role].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="mb-1 h-px bg-[#E8EDF5] dark:bg-[rgba(120,160,220,0.12)]" />
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium text-[#B4233C] transition-colors hover:bg-rose-50 disabled:opacity-60 dark:text-rose-300 dark:hover:bg-rose-500/10"
          >
            <LuLogOut aria-hidden="true" className="h-[18px] w-[18px]" />
            {loggingOut ? t("loggingOut") : t("logout")}
          </button>
        </AnchoredPopover>
      )}
    </div>
  );
}

export function DashboardShell({
  children,
  platform,
  activeItem,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  showSearch = true,
  mobileTitle,
  showUpgradeCard,
  navBadges,
}: DashboardShellProps) {
  const t = useTranslations("channels.dashboardShell");
  const tv = useTranslations("workspaceShared.video.nav");
  const videoNavKeys: Record<string, string> = {
    reports: "reports", "tiktok-growth": "growth", "tiktok-videos": "videos", "tiktok-posts": "upload", "tiktok-comments": "comments",
    youtube: "reports", "youtube-growth": "growth", "youtube-videos": "videos", "youtube-upload": "upload", "youtube-comments": "comments",
  };
  const navigation = platform ? workspaceNav[platform].map(item => (platform === "youtube" || platform === "tiktok") && videoNavKeys[item.id] ? { ...item, label: tv(videoNavKeys[item.id]) } : item) : [];
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    readSidebarCollapsed,
    getSidebarCollapsedServerSnapshot,
  );
  const setCollapsed = useCallback((updater: boolean | ((previous: boolean) => boolean)) => {
    const next = typeof updater === "function" ? updater(readSidebarCollapsed()) : updater;
    writeSidebarCollapsed(next);
  }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchButtonRef = useRef<HTMLButtonElement>(null);
  useDismiss(mobileSearchOpen, setMobileSearchOpen, mobileSearchRef, mobileSearchButtonRef);
  const drawerRef = useRef<HTMLDivElement>(null);
  useModalFocus(drawerOpen, drawerRef);
  const resolvedShowUpgradeCard = showUpgradeCard ?? platform === "facebook";
  const resolvedSearchPlaceholder = searchPlaceholder ?? t("defaultSearchPlaceholder");
  const resolvedMobileTitle = mobileTitle ?? t("defaultMobileTitle");
  const { theme, setMode } = useTheme();
  const nextThemeLabel =
    theme === "dark" ? t("themeToLight") : t("themeToDark");

  const handleThemeToggle = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setMode(nextTheme);

    // A change made in an authenticated workspace should follow the account
    // to other devices, while the local value still works if the API is down.
    void updatePreferences({ theme: nextTheme }).catch(() => undefined);
  };


  useEffect(() => {
    if (!drawerOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[data-anchored-popover]")) setDrawerOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = () => { if (desktop.matches) setDrawerOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("keydown", handleKey);
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!showSearch) return;
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [showSearch]);

  const desktopSidebar = (
    <WorkspaceSidebar collapsed={collapsed}>
      <SidebarContent
        collapsed={collapsed}
        platform={platform}
        activeItem={activeItem}
        navigation={navigation}
        showUpgradeCard={resolvedShowUpgradeCard}
        navBadges={navBadges}
        onToggleCollapse={() => setCollapsed((value) => !value)}
      />
    </WorkspaceSidebar>
  );

  const mobileSidebar = drawerOpen ? (
    <div ref={drawerRef} role="dialog" aria-modal="true" aria-label="Điều hướng workspace" tabIndex={-1}
      onClick={event => { if ((event.target as HTMLElement).closest("a[href]")) setDrawerOpen(false); }}
      className="fixed inset-0 z-50 xl:hidden">
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={() => setDrawerOpen(false)}
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
      />
      <WorkspaceSidebar variant="mobile">
        <SidebarContent
          collapsed={false}
          platform={platform}
          activeItem={activeItem}
          navigation={navigation}
          showUpgradeCard={resolvedShowUpgradeCard}
          navBadges={navBadges}
        />
      </WorkspaceSidebar>
    </div>
  ) : undefined;

  const header = (
    <WorkspaceHeader>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={`${iconButtonClass} xl:hidden`}
            aria-label={t("openMenu")}
            aria-expanded={drawerOpen}
          >
            <LuMenu aria-hidden="true" className="h-[22px] w-[22px]" />
          </button>

          {showSearch && (
            <div className="hidden min-w-0 flex-1 max-w-[620px] sm:block">
              <WorkspaceSearch value={searchValue} onChange={onSearchChange} placeholder={resolvedSearchPlaceholder} inputRef={searchInputRef} />
            </div>
          )}
          <span
            className={`min-w-0 truncate text-[16px] font-semibold text-[#17243D] dark:text-white ${
              showSearch ? "sm:hidden" : ""
            }`}
          >
            {resolvedMobileTitle}
          </span>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {showSearch && <div ref={mobileSearchRef} className="sm:hidden">
              <button ref={mobileSearchButtonRef} type="button" onClick={() => setMobileSearchOpen(value => !value)}
                className={iconButtonClass} aria-label="Mở tìm kiếm" aria-expanded={mobileSearchOpen} aria-haspopup="dialog">
                <LuSearch aria-hidden="true" className="h-5 w-5" />
              </button>
              {mobileSearchOpen && <AnchoredPopover anchorRef={mobileSearchButtonRef} width={560} align="end"
                role="dialog" aria-label={t("searchAriaLabel")} className="rounded-xl border border-[#DCE4F0] bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-[#0B1628]">
                <p className="mb-2 text-sm font-semibold">{t("searchAriaLabel")}</p>
                <WorkspaceSearch autoFocus value={searchValue} onChange={onSearchChange} placeholder={resolvedSearchPlaceholder} onNavigate={() => setMobileSearchOpen(false)} />
              </AnchoredPopover>}
            </div>}
            <OrgSwitcher />
            <button
              type="button"
              onClick={handleThemeToggle}
              className={iconButtonClass}
              title={nextThemeLabel}
              aria-label={nextThemeLabel}
            >
              {theme === "dark" ? (
                <LuSun aria-hidden="true" className="h-5 w-5" />
              ) : (
                <LuMoon aria-hidden="true" className="h-5 w-5" />
              )}
            </button>
            <NotificationBell buttonClassName={iconButtonClass} />
            <button
              type="button"
              disabled
              className={`${iconButtonClass} hidden sm:flex`}
              title={t("helpNotImplemented")}
              aria-label={t("helpNotImplemented")}
            >
              <LuCircleHelp aria-hidden="true" className="h-[22px] w-[22px]" />
            </button>
            <div className="mx-1 hidden h-8 w-px bg-[#E3E9F2] dark:bg-[rgba(120,160,220,0.14)] md:block" />
            <AccountMenu />
          </div>
    </WorkspaceHeader>
  );

  return (
    <WorkspaceLayout
      collapsed={collapsed}
      desktopSidebar={desktopSidebar}
      mobileSidebar={mobileSidebar}
      header={header}
    >
      {children}
    </WorkspaceLayout>
  );
}
