"use client";
import { channelContext, selectChannel } from "@/lib/channel-context";

import type { ComponentType, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import {
  LuArrowRight,
  LuBuilding2,
  LuChartNoAxesColumn,
  LuCheck,
  LuChevronDown,
  LuChevronsLeft,
  LuChevronsRight,
  LuCircleHelp,
  LuCircleUser,
  LuFlag,
  LuHouse,
  LuLink2,
  LuLock,
  LuLogOut,
  LuMenu,
  LuMessageCircle,
  LuMessageSquareText,
  LuMoon,
  LuNewspaper,
  LuSearch,
  LuSettings,
  LuSun,
  LuUserRound,
  LuUsers,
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
  type WorkspaceNavChild,
  type WorkspaceNavId,
  type WorkspaceNavItem,
  type WorkspacePlatform,
} from "@/app/workspace/workspace-nav";

type DashboardShellProps = {
  children: ReactNode;
  platform?: WorkspacePlatform;
  activeItem: WorkspaceNavId;
  activeSubItem?: string;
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
  children?: readonly WorkspaceNavChild[];
};

const platformNames: Record<WorkspacePlatform, string> = {
  omnichannel: "All Channels",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  zalo: "Zalo",
};

type WorkspaceSearchResult = { href: string; title: string; path: string; keywords: string };

const systemSearchItems: WorkspaceSearchResult[] = [
  { href: "/platforms", title: "Trung tâm nền tảng (Platform Hub)", path: "/platforms", keywords: "platforms hub trang chủ trung tâm nền tảng home" },
  { href: "/platforms/connections?platform=all", title: "Kết nối nền tảng", path: "/platforms/connections", keywords: "kết nối tài khoản oauth token facebook zalo tiktok youtube connections" },
  { href: "/omnichannel", title: "Hộp thư hợp nhất (All Channels)", path: "/omnichannel", keywords: "hộp thư hợp nhất tin nhắn đa kênh omnichannel inbox" },
  { href: "/notifications", title: "Thông báo", path: "/notifications", keywords: "thông báo notifications chuông" },
  { href: "/app", title: "Ứng dụng & Webhook", path: "/app", keywords: "app webhook api ứng dụng" },
  { href: "/account", title: "Tài khoản cá nhân", path: "/account", keywords: "tài khoản cá nhân hồ sơ account profile" },
  { href: "/settings", title: "Cài đặt hệ thống & Tổ chức", path: "/settings", keywords: "cài đặt tổ chức giao diện ngôn ngữ settings theme organization" },
  { href: "/workspace/youtube/guide", title: "Hướng dẫn kết nối YouTube", path: "/workspace/youtube/guide", keywords: "hướng dẫn guide youtube kết nối" },
  { href: "/admin/users", title: "Quản lý người dùng (Admin)", path: "/admin/users", keywords: "quản lý người dùng admin thành viên users" },
];

const workspaceSearchIndex: WorkspaceSearchResult[] = (() => {
  const seen = new Set<string>();
  const entries: WorkspaceSearchResult[] = [];
  const push = (entry: WorkspaceSearchResult) => {
    if (seen.has(entry.href)) return;
    seen.add(entry.href);
    entries.push(entry);
  };
  for (const [platform, items] of Object.entries(workspaceNav)) {
    const platformName = platformNames[platform as WorkspacePlatform];
    for (const item of items) {
      if (item.href) {
        push({
          href: item.href,
          title: `${item.label} · ${platformName}`,
          path: item.href,
          keywords: `${item.label} ${platformName} ${item.href.replaceAll("/", " ")}`.toLocaleLowerCase("vi"),
        });
      }
      if ("children" in item && item.children) {
        for (const child of item.children) {
          push({
            href: child.href,
            title: `${child.label} · ${platformName}`,
            path: child.href,
            keywords: `${child.label} ${item.label} ${platformName} ${child.href.replaceAll("/", " ")}`.toLocaleLowerCase("vi"),
          });
        }
      }
    }
  }
  for (const item of systemSearchItems) {
    if (item.href !== "/omnichannel") push(item);
  }
  return entries;
})();

const suggestedSearchLinks: WorkspaceSearchResult[] = [
  systemSearchItems[1],
  systemSearchItems[2],
  { href: "/workspace/facebook", title: "Tổng quan · Facebook", path: "/workspace/facebook", keywords: "" },
  { href: "/workspace/zalo/overview", title: "Tổng quan · Zalo", path: "/workspace/zalo/overview", keywords: "" },
  systemSearchItems[6],
];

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
    if (!query) return suggestedSearchLinks;
    const terms = query.split(/\s+/).filter(Boolean);
    return workspaceSearchIndex.filter((item) => terms.every((term) => item.keywords.includes(term))).slice(0, 7);
  }, [query]);
  const open = focused;
  const navigate = (result: WorkspaceSearchResult) => {
    setFocused(false);
    onNavigate?.();
    router.push(result.href);
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="relative block">
        <span className="sr-only">Tìm kiếm trong hệ thống</span>
        <LuSearch aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-app-ink-muted" />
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
          placeholder={placeholder} role="combobox" aria-label="Tìm kiếm trong hệ thống" aria-expanded={open} aria-autocomplete="list" aria-controls={resultsId}
          className="h-10 w-full rounded-full border border-app-border bg-app-canvas/85 pl-10 pr-16 text-[13.5px] text-app-ink outline-none transition placeholder:text-app-ink-muted/75 focus:border-app-primary focus:bg-app-surface focus:ring-2 focus:ring-app-primary/15 dark:bg-app-field" />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full border border-app-border bg-app-surface px-2 py-0.5 text-[11.5px] font-semibold text-app-ink-muted">Ctrl K</kbd>
      </label>
      {open && <div id={resultsId} role="listbox" className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-app-border bg-app-surface p-1.5 shadow-[0_16px_36px_rgba(15,23,42,0.16)]">
        <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-app-ink-muted">
          {query ? "Kết quả tìm kiếm" : "Đi nhanh tới"}
        </p>
        {results.length ? results.map((result, index) => (
          <button key={result.href} type="button" role="option" aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => navigate(result)}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${index === activeIndex ? "bg-app-primary-soft text-app-primary-ink" : "hover:bg-app-muted"}`}>
            <LuSearch aria-hidden="true" className="h-4 w-4 shrink-0 text-app-ink-muted" />
            <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold text-app-ink">{result.title}</span><span className="mt-0.5 block truncate text-[11.5px] text-app-ink-muted">{result.path}</span></span>
            <LuArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-app-ink-muted" />
          </button>
        )) : <p className="px-3 py-3 text-sm text-app-ink-muted">Không tìm thấy trang phù hợp.</p>}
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
    children: item.children,
  };
}

function normalizePath(path: string): string {
  const base = path.split("?")[0] ?? "";
  return base.replace(/\/$/, "") || "/";
}

function matchesPath(pathname: string, target: string, exact = false): number {
  const norm = normalizePath(target);
  if (pathname === norm) return norm.length + 1000;
  if (!exact && norm !== "/" && pathname.startsWith(`${norm}/`)) return norm.length;
  return -1;
}

function findActiveChildId(
  item: NavigationItem,
  pathname: string,
  activeItem: string,
  activeSubItem?: string,
): string | null {
  const children = item.children;
  if (!children?.length) return null;

  if (activeSubItem && children.some((child) => child.id === activeSubItem)) {
    return activeSubItem;
  }

  // Pick longest matching pathname / matchPrefix first so nested routes like
  // /workspace/facebook/pages/performance beat /workspace/facebook/pages.
  let bestId: string | null = null;
  let bestScore = -1;
  for (const child of children) {
    const hrefScore = matchesPath(pathname, child.href, Boolean(child.exact));
    if (hrefScore > bestScore) {
      bestScore = hrefScore;
      bestId = child.id;
    }
    for (const prefix of child.matchPrefixes ?? []) {
      const score = matchesPath(pathname, prefix, false);
      if (score > bestScore) {
        bestScore = score;
        bestId = child.id;
      }
    }
  }
  if (bestId) return bestId;

  if (children.some((child) => child.id === activeItem)) {
    return activeItem;
  }
  return null;
}

const iconButtonClass =
  "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-app-ink-muted transition-colors hover:bg-app-muted hover:text-app-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-not-allowed disabled:opacity-50";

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

  const className = `group relative flex min-h-11 w-full items-center rounded-xl border text-[13.5px] font-medium transition-colors duration-200 ${
    collapsed ? "justify-center px-0 py-1.5" : "gap-2.5 px-2.5 py-1.5"
  } ${
    isCurrent
      ? "border-sky-300/80 bg-[#EAF5FF] font-semibold text-[#0369A1] shadow-[0_2px_8px_rgba(14,165,233,0.10)] dark:border-sky-400/35 dark:bg-sky-500/14 dark:text-sky-100"
      : item.href
        ? "border-transparent text-app-ink-muted hover:bg-app-muted/75 hover:text-app-ink"
        : "cursor-not-allowed border-transparent text-app-ink-muted/50"
  }`;

  const content = (
    <>
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
          isCurrent
            ? "bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_4px_12px_rgba(14,165,233,0.30)]"
            : "bg-app-muted/80 text-app-ink-muted group-hover:bg-app-primary-soft group-hover:text-app-primary-ink"
        }`}
      >
        <Icon aria-hidden="true" strokeWidth={1.85} className="h-[17px] w-[17px]" />
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-left transition-[max-width,opacity] duration-200 ${
          collapsed ? "max-w-0 opacity-0" : "max-w-[200px] opacity-100"
        }`}
      >
        {item.label}
      </span>
      {showBadge &&
        (collapsed ? (
          <span
            className={`absolute right-2 top-1.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 text-[10px] font-semibold ${badgeClass}`}
          >
            {formatBadge(badge)}
          </span>
        ) : (
          <span
            className={`flex h-5 min-w-[26px] shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-semibold leading-none tabular-nums ${badgeClass}`}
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
  activeSubItem,
  navigation,
  showUpgradeCard,
  navBadges,
  onToggleCollapse,
}: {
  collapsed: boolean;
  platform?: WorkspacePlatform;
  activeItem: WorkspaceNavId;
  activeSubItem?: string;
  navigation: readonly WorkspaceNavItem[];
  showUpgradeCard: boolean;
  navBadges?: DashboardShellProps["navBadges"];
  onToggleCollapse?: () => void;
}) {
  const t = useTranslations("channels.dashboardShell");
  const { user } = useAuth();
  const { activeOrg } = useOrganization();
  const isAdmin = user?.role?.toLowerCase() === "admin" || activeOrg?.role === "ADMIN";
  const isRestricted = (itemId: string) =>
    platform === "zalo" && itemId === "bulk-messaging" && !isAdmin;
  const pathname = normalizePath(usePathname() ?? "");
  const [groupToggles, setGroupToggles] = useState<Record<string, boolean>>({});
  const navigationItems: NavigationItem[] = navigation.map((item) =>
    toNavigationItem(item, t),
  );
  const primaryNavigation = navigationItems.filter((item) => !secondaryNavigationIds.has(item.id));
  const secondaryNavigation = navigationItems.filter((item) => secondaryNavigationIds.has(item.id));

  const renderItems = (items: NavigationItem[]) =>
    items.map((item) => {
      if (item.children?.length) {
        const activeChildId = findActiveChildId(item, pathname, activeItem, activeSubItem);
        const isGroupActive = item.id === activeItem || Boolean(activeChildId);
        if (collapsed) {
          return (
            <li key={item.id}>
              <NavigationLink
                item={item}
                collapsed
                isCurrent={isGroupActive}
                badge={navBadges?.[item.id] ?? 0}
              />
            </li>
          );
        }
        const isOpen = groupToggles[item.id] ?? isGroupActive;
        const Icon = item.icon;
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() =>
                setGroupToggles((prev) => ({ ...prev, [item.id]: !isOpen }))
              }
              aria-expanded={isOpen}
              className={`group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-[13.5px] font-medium leading-snug transition-colors ${
                isGroupActive
                  ? "border-sky-300/80 bg-[#EAF5FF] font-semibold text-[#0369A1] shadow-[0_2px_8px_rgba(14,165,233,0.10)] dark:border-sky-400/35 dark:bg-sky-500/14 dark:text-sky-100"
                  : isOpen
                    ? "border-app-border/70 bg-app-muted/65 text-app-ink"
                    : "border-transparent text-app-ink-muted hover:bg-app-muted/75 hover:text-app-ink"
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                  isGroupActive
                    ? "bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_4px_12px_rgba(14,165,233,0.30)]"
                    : "bg-app-muted/80 text-app-ink-muted group-hover:bg-app-primary-soft group-hover:text-app-primary-ink"
                }`}
              >
                <Icon aria-hidden="true" strokeWidth={1.85} className="h-[17px] w-[17px]" />
              </span>
              <span className="min-w-0 flex-1">{item.label}</span>
              {isRestricted(item.id) && (
                <LuLock
                  aria-label="Chỉ dành cho Quản trị viên"
                  title="Chỉ dành cho Quản trị viên"
                  className="h-3.5 w-3.5 shrink-0 text-amber-500"
                />
              )}
              <LuChevronDown
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 text-app-ink-muted transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            {isOpen && (
              <ul className="ml-[22px] mt-1.5 space-y-1 border-l-2 border-sky-200/85 pl-3.5 dark:border-sky-400/20">
                {item.children.map((child) => {
                  const childActive = child.id === activeChildId;
                  return (
                    <li key={child.id}>
                      <Link
                        href={child.href}
                        aria-current={childActive ? "page" : undefined}
                        className={`flex min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px] leading-snug transition-colors ${
                          childActive
                            ? "border-sky-300/80 bg-[#EAF5FF] font-semibold text-[#0369A1] dark:border-sky-400/35 dark:bg-sky-500/16 dark:text-sky-100"
                            : "border-transparent font-medium text-app-ink-muted hover:bg-app-muted/70 hover:text-app-ink"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                            childActive ? "bg-app-primary" : "bg-app-ink-muted/35"
                          }`}
                        />
                        <span className="min-w-0 flex-1">{child.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      }
      return (
        <li key={item.id}>
          <NavigationLink
            item={item}
            collapsed={collapsed}
            isCurrent={item.id === activeItem}
            badge={navBadges?.[item.id] ?? 0}
          />
        </li>
      );
    });

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden bg-[radial-gradient(120%_42%_at_0%_100%,rgba(14,165,233,0.06),transparent_70%)] dark:bg-[radial-gradient(130%_44%_at_0%_100%,rgba(14,165,233,0.18),rgba(37,99,235,0.08)_45%,transparent_75%)]"
      />

      <div
        className={`relative flex shrink-0 items-center transition-[padding] duration-200 ${
          collapsed ? "flex-col gap-2 px-2 py-3" : "h-[66px] justify-between gap-2 px-4"
        }`}
      >
        <Link
          href="/platforms"
          title="Về Control Center"
          className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-primary"
          aria-label={t("brandAriaLabel")}
        >
          <BrandMark className="h-7 w-9 shrink-0" />
          <span
            className={`truncate text-[18px] font-bold leading-none tracking-[-0.02em] text-app-ink transition-[max-width,opacity] duration-200 ${
              collapsed ? "max-w-0 opacity-0" : "max-w-[160px] opacity-100"
            }`}
          >
            Martech100
          </span>
        </Link>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? t("expandNav") : t("collapseNav")}
            aria-label={collapsed ? t("expandNav") : t("collapseNav")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-canvas/80 text-app-ink-muted transition hover:border-app-primary/40 hover:bg-app-primary-soft hover:text-app-primary-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary"
          >
            {collapsed ? (
              <LuChevronsRight aria-hidden="true" className="h-4 w-4" />
            ) : (
              <LuChevronsLeft aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      <div className="relative mt-0.5">
        <PlatformSwitcher collapsed={collapsed} current={platform} />
      </div>

      <nav
        aria-label={t("mainNavAriaLabel")}
        className={`relative min-h-0 flex-1 overflow-y-auto pb-4 pt-1 ${collapsed ? "px-3" : "px-3.5"}`}
      >
        {!collapsed && (
          <p className="mb-2 px-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-app-ink-muted">
            Không gian làm việc
          </p>
        )}
        <ul className="space-y-1.5">{renderItems(primaryNavigation)}</ul>
        {secondaryNavigation.length > 0 && (
          <>
            <div className="mx-1.5 my-4 h-px bg-app-border" />
            <ul className="space-y-1.5">{renderItems(secondaryNavigation)}</ul>
          </>
        )}
      </nav>

      {showUpgradeCard && !collapsed && (
        <div className="relative border-t border-app-border p-4">
          <Link
            href={
              platform && platform !== "omnichannel"
                ? `/platforms/connections?platform=${platform}`
                : "/platforms/connections?platform=all"
            }
            className="group flex items-center gap-3 rounded-xl border border-app-border bg-app-canvas/70 px-3.5 py-2.5 transition-colors hover:border-app-primary/40 hover:bg-app-primary-soft/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary"
          >
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block text-[12px] font-medium text-app-ink-muted">Quản lý tích hợp</span>
              <span className="mt-0.5 block text-[13.5px] font-semibold text-app-primary-ink">
                Kết nối &amp; cấu hình kênh
              </span>
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-surface text-app-ink-muted transition group-hover:border-app-primary group-hover:text-app-primary-ink">
              <LuArrowRight aria-hidden="true" className="h-4 w-4" />
            </span>
          </Link>
        </div>
      )}
    </>
  );
}

/** Only renders once the user belongs to more than one organization — a single-org user never needs this. */
const subscribeChannel = () => () => {};
function ChannelSwitcher({ platform }: { platform: WorkspacePlatform }) {
  const { user } = useAuth();
  const { activeOrg, loading } = useOrganization();
  const context = useSyncExternalStore(subscribeChannel, channelContext, () => "");
  const [target, actor, org, owner] = context.split(":");
  const selected = target === platform ? owner : "";
  const members = activeOrg?.role === "ADMIN"
    ? activeOrg.members.filter(m => m.userId !== user?.id) : [];
  const path = usePathname();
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

  if (!user || path?.startsWith("/workspace/zalo/bulk-messaging") || platform === "omnichannel") return null;
  if (selected && (actor !== user.id || org !== activeOrg?.organization.id ||
      !members.some(m => m.userId === selected))) {
    return (
      <button
        type="button"
        className="inline-flex h-9 items-center rounded-xl border border-amber-300 bg-amber-50 px-3 text-[12.5px] font-semibold text-amber-900 transition hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25"
        onClick={() => selectChannel(platform, "", "", "")}
      >
        {loading ? "Đang kiểm tra quyền…" : "Thoát chế độ quản lý kênh"}
      </button>
    );
  }
  if (!activeOrg || !members.length) return null;

  const selectedMember = selected ? members.find(m => m.userId === selected) : undefined;
  const selectedName = selectedMember
    ? (selectedMember.username ?? selectedMember.email ?? selectedMember.userId)
    : "";
  const currentLabel = selectedMember ? `Kênh của ${selectedName}` : "Kênh của tôi";

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Sử dụng kênh của"
        title="Sử dụng kênh của thành viên"
        className={`group inline-flex h-9 max-w-[180px] items-center gap-2 rounded-xl border pl-3 pr-2.5 text-[13px] font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] sm:max-w-[220px] ${
          selectedMember
            ? "border-amber-300 bg-amber-50/95 text-amber-900 shadow-[0_1px_2px_rgba(217,119,6,0.08)] hover:border-amber-400 hover:bg-amber-100/80 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:border-amber-400/60"
            : "border-[#DCE4F0] bg-white text-[#17243D] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#B9D2FF] hover:bg-[#F8FBFF] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0B1628]/90 dark:text-slate-100 dark:hover:border-[rgba(120,160,220,0.34)] dark:hover:bg-[#102038]"
        }`}
      >
        {selectedMember ? (
          <LuUsers aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
        ) : (
          <LuUserRound aria-hidden="true" className="h-4 w-4 shrink-0 text-app-ink-muted transition-colors group-hover:text-app-primary" />
        )}
        <span className="truncate">{currentLabel}</span>
        <LuChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
            selectedMember
              ? "text-amber-700 dark:text-amber-300"
              : "text-app-ink-muted group-hover:text-app-ink"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.48)]"
        >
          <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-app-ink-muted">
            Chuyển kênh làm việc
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              selectChannel(platform, user.id, activeOrg.organization.id, "");
              setOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition ${
              !selected
                ? "bg-[#EEF4FF] font-semibold text-[#1565D8] dark:bg-[#1877F2]/18 dark:text-[#CFE0FF]"
                : "text-[#354B6B] hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5"
            }`}
          >
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[11px] font-bold ${
              !selected
                ? "bg-[#1D4ED8] text-white"
                : "bg-[#F1F5FB] text-[#475569] dark:bg-white/10 dark:text-slate-300"
            }`}>
              <LuUserRound aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate">Kênh của tôi</span>
            {!selected && <LuCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-[#1D4ED8] dark:text-[#8DBBFF]" />}
          </button>

          <div className="my-1 border-t border-[#EDF1F7] dark:border-white/10" />

          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {members.map(m => {
              const name = m.username ?? m.email ?? m.userId;
              const isCurrent = selected === m.userId;
              return (
                <button
                  key={m.userId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    selectChannel(platform, user.id, activeOrg.organization.id, m.userId);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition ${
                    isCurrent
                      ? "bg-amber-50 font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
                      : "text-[#354B6B] hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5"
                  }`}
                >
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[11px] font-bold uppercase ${
                    isCurrent
                      ? "bg-amber-500 text-white"
                      : "bg-[#E8F1FF] text-[#1D4ED8] dark:bg-[#1877F2]/20 dark:text-[#9BC4FF]"
                  }`}>
                    {name.charAt(0)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">Kênh của {name}</span>
                  {isCurrent && <LuCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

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
        className="flex h-9 max-w-[200px] items-center gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3 text-left transition hover:border-[#B9D2FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]/80 dark:hover:border-[rgba(120,160,220,0.3)]"
      >
        <LuBuilding2 aria-hidden="true" className="h-4 w-4 shrink-0 text-app-ink-muted" />
        <span className="truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
          {activeOrg?.organization.name ?? t("chooseOrg")}
        </span>
        <LuChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-app-ink-muted transition-transform ${open ? "rotate-180" : ""}`}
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
                <span className="shrink-0 text-[11.5px] text-app-ink-muted">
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

function HelpMenu() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDismiss(open, setOpen, panelRef, buttonRef);

  return (
    <div ref={panelRef} className="relative hidden sm:block">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Hướng dẫn nhanh"
        title="Hướng dẫn nhanh"
        className={iconButtonClass}
      >
        <LuCircleHelp aria-hidden="true" className="h-[19px] w-[19px]" />
      </button>
      {open && (
        <AnchoredPopover
          anchorRef={buttonRef}
          width={300}
          placement="bottom"
          align="end"
          role="dialog"
          aria-label="Hướng dẫn nhanh"
          className="rounded-2xl border border-app-border bg-app-surface p-3.5 text-app-ink shadow-[0_18px_40px_rgba(15,23,42,0.16)]"
        >
          <p className="text-[13.5px] font-bold">Hướng dẫn sử dụng nhanh</p>
          <ol className="mt-2.5 space-y-2 text-[12.5px] text-app-ink-muted">
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-[10px] font-bold text-app-primary-ink">1</span>
              <span>Kết nối kênh tại nút <strong className="text-app-ink">Kết nối & cấu hình kênh</strong> ở cuối thanh bên trái.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-[10px] font-bold text-app-primary-ink">2</span>
              <span>Chuyển nhanh giữa các kênh bằng menu ngay dưới logo Martech100.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-[10px] font-bold text-app-primary-ink">3</span>
              <span>Nhấn <kbd className="rounded border border-app-border bg-app-muted px-1 py-0.5 text-[10px] font-semibold">Ctrl K</kbd> để nhảy nhanh đến bất kỳ trang nào.</span>
            </li>
          </ol>
        </AnchoredPopover>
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
        className="flex h-10 items-center gap-2.5 rounded-xl py-1 pl-1 pr-1.5 text-left transition-colors hover:bg-[#EEF2F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1877F2] dark:hover:bg-white/[0.05] md:pr-2"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-[13px] font-bold text-white ring-2 ring-white dark:ring-[#0F1B2E]">
          {initial}
        </span>
        <span className="hidden min-w-0 max-w-[160px] leading-tight md:block">
          <span className="block truncate text-[13.5px] font-semibold text-[#17243D] dark:text-white">{displayName}</span>
          {role && (
            <span className="block truncate text-[12px] text-app-ink-muted">{role}</span>
          )}
        </span>
        <LuChevronDown
          aria-hidden="true"
          className={`hidden h-4 w-4 shrink-0 text-app-ink-muted transition-transform sm:block md:ml-1 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={240} placement="bottom" align="end"
          role="menu"
          className="overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          <div className="px-3 pb-2.5 pt-2">
            <p className="truncate text-[14px] font-semibold text-[#17243D] dark:text-white">{displayName}</p>
            <p className="mt-0.5 truncate text-[12px] text-app-ink-muted">
              {[user?.username, role].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="mb-1 h-px bg-app-border" />
          <div className="space-y-0.5 py-1">
            <Link
              href="/account"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium text-app-ink-muted transition-colors hover:bg-app-muted hover:text-app-ink"
            >
              <LuCircleUser aria-hidden="true" className="h-[17px] w-[17px]" />
              Tài khoản cá nhân
            </Link>
            <Link
              href="/platforms/connections?platform=all"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium text-app-ink-muted transition-colors hover:bg-app-muted hover:text-app-ink"
            >
              <LuLink2 aria-hidden="true" className="h-[17px] w-[17px]" />
              Kết nối nền tảng
            </Link>
            <Link
              href="/settings"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium text-app-ink-muted transition-colors hover:bg-app-muted hover:text-app-ink"
            >
              <LuSettings aria-hidden="true" className="h-[17px] w-[17px]" />
              Cài đặt hệ thống
            </Link>
            {user?.role === "admin" && (
              <Link
                href="/admin/users"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium text-app-ink-muted transition-colors hover:bg-app-muted hover:text-app-ink"
              >
                <LuUserRound aria-hidden="true" className="h-[17px] w-[17px]" />
                Quản lý người dùng
              </Link>
            )}
          </div>
          <div className="my-1 h-px bg-app-border" />
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] font-medium text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-60 dark:text-rose-300 dark:hover:bg-rose-500/10"
          >
            <LuLogOut aria-hidden="true" className="h-[17px] w-[17px]" />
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
  activeSubItem,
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
  const resolvedShowUpgradeCard =
    showUpgradeCard ??
    (platform === "omnichannel" ||
      platform === "facebook" ||
      platform === "tiktok" ||
      platform === "youtube" ||
      platform === "zalo");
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
        activeSubItem={activeSubItem}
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
          activeSubItem={activeSubItem}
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
            {platform && <ChannelSwitcher platform={platform} />}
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
            <HelpMenu />
            <div className="mx-1 hidden h-7 w-px bg-app-border md:block" />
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
