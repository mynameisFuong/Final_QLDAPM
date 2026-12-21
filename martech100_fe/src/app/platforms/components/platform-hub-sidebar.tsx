"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/app/theme";
import { updatePreferences } from "@/services/settingsService";
import type { IconType } from "react-icons";
import {
  LuBell,
  LuChevronDown,
  LuCircleUser,
  LuHouse,
  LuLink2,
  LuLogOut,
  LuMoon,
  LuSettings,
  LuSun,
  LuUserRound,
  LuWebhook,
} from "react-icons/lu";
import { LogoMark } from "@/app/workspace/components/icons";
import { useNotifications } from "@/context/NotificationsContext";
import { PlatformIcon } from "./platform-icon";

type HubNavigationId =
  | "platforms"
  | "connections"
  | "notifications"
  | "app"
  | "admins"
  | "account"
  | "settings";

const primaryHubNav: Array<{ id: HubNavigationId; icon: IconType; href: string }> = [
  { id: "platforms", icon: LuHouse, href: "/platforms" },
  { id: "connections", icon: LuLink2, href: "/platforms/connections?platform=all" },
  { id: "notifications", icon: LuBell, href: "/notifications" },
  { id: "app", icon: LuWebhook, href: "/app" },
];

const accountHubNav: Array<{ id: HubNavigationId; icon: IconType; href: string }> = [
  { id: "account", icon: LuCircleUser, href: "/account" },
  { id: "settings", icon: LuSettings, href: "/settings" },
];

type ConnectionSectionId = "all" | "zalo" | "facebook" | "tiktok" | "youtube";

type HubSubNavItem = {
  id: string;
  label: string;
  href: string;
  icon?: "zalo" | "facebook" | "tiktok" | "youtube";
};

const hubSubNavGroups: Partial<Record<HubNavigationId, readonly HubSubNavItem[]>> = {
  connections: [
    { id: "all", label: "Tổng quan kết nối", href: "/platforms/connections?platform=all" },
    { id: "zalo", label: "Zalo", href: "/platforms/connections?platform=zalo&manage=zalo", icon: "zalo" },
    { id: "facebook", label: "Facebook", href: "/platforms/connections?platform=facebook&manage=facebook", icon: "facebook" },
    { id: "tiktok", label: "TikTok", href: "/platforms/connections?platform=tiktok&manage=tiktok", icon: "tiktok" },
    { id: "youtube", label: "YouTube", href: "/platforms/connections?platform=youtube&manage=youtube", icon: "youtube" },
  ],
  admins: [
    { id: "list", label: "Danh sách người dùng", href: "/admin/users" },
    { id: "bulk", label: "Tạo hàng loạt", href: "/admin/users/bulk" },
  ],
  settings: [
    { id: "organizations", label: "Tổ chức", href: "/settings?tab=organizations" },
    { id: "theme", label: "Giao diện", href: "/settings?tab=theme" },
    { id: "system", label: "Cài đặt chung", href: "/settings?tab=system" },
  ],
};

export function PlatformHubSidebar({
  activeItem = "platforms",
  activeConnectionSection,
  activeSubSection,
}: {
  activeItem?: HubNavigationId;
  activeConnectionSection?: ConnectionSectionId;
  activeSubSection?: string;
}) {
  const t = useTranslations("platforms.sidebar");
  const { user, logout } = useAuth();
  const { theme, setMode } = useTheme();
  const { unreadCount } = useNotifications();
  const [loggingOut, setLoggingOut] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const activeSection = activeSubSection ?? activeConnectionSection;
  const initial = (user?.name || user?.username || "M").charAt(0).toUpperCase();

  const workspaceItems = useMemo(() => {
    if (user?.role !== "admin") return primaryHubNav;
    return [...primaryHubNav, { id: "admins" as HubNavigationId, icon: LuUserRound, href: "/admin/users" }];
  }, [user?.role]);

  const signOut = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setMode(nextTheme);
    void updatePreferences({ theme: nextTheme }).catch(() => undefined);
  };

  const renderNavItem = (item: { id: HubNavigationId; icon: IconType; href: string }) => {
    const isActive = item.id === activeItem;
    const subItems = hubSubNavGroups[item.id];
    if (subItems?.length) {
      const isOpen = openGroups[item.id] ?? isActive;
      const defaultChildId = item.id === "connections" ? "all" : item.id === "admins" ? "list" : "organizations";
      const currentSection = isActive ? (activeSection ?? defaultChildId) : undefined;
      return (
        <li key={item.id}>
          {/* Mobile horizontal bar: single direct link */}
          <Link
            href={item.href}
            aria-label={t(`nav.${item.id}`)}
            aria-current={isActive ? "page" : undefined}
            className={`relative flex h-10 items-center gap-3 whitespace-nowrap rounded-xl px-3 text-[13.5px] font-medium transition-colors lg:hidden ${
              isActive
                ? "bg-app-primary text-white shadow-[0_4px_14px_rgba(37,99,235,0.28)]"
                : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
            }`}
          >
            <item.icon
              className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-white" : ""}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{t(`nav.${item.id}`)}</span>
          </Link>

          {/* Desktop vertical collapsible tree */}
          <div className="hidden lg:block">
            <button
              type="button"
              onClick={() =>
                setOpenGroups((prev) => ({ ...prev, [item.id]: !isOpen }))
              }
              aria-expanded={isOpen}
              className={`relative flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] font-medium leading-snug transition-colors ${
                isActive
                  ? "bg-app-primary/12 font-semibold text-app-primary-ink"
                  : isOpen
                    ? "bg-app-muted/70 text-app-ink"
                    : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
              }`}
            >
              <item.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{t(`nav.${item.id}`)}</span>
              <LuChevronDown
                className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {isOpen && (
              <ul className="ml-5 mt-1 space-y-0.5 border-l-2 border-app-border/80 pl-3">
                {subItems.map((child) => {
                  const childActive = isActive && currentSection === child.id;
                  return (
                    <li key={child.id}>
                      <Link
                        href={child.href}
                        aria-current={childActive ? "page" : undefined}
                        className={`flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] leading-snug transition-colors ${
                          childActive
                            ? "bg-app-primary font-semibold text-white shadow-[0_3px_10px_rgba(37,99,235,0.24)]"
                            : "font-medium text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
                        }`}
                      >
                        {child.icon && (
                          <PlatformIcon icon={child.icon} className="size-4 shrink-0" daylight />
                        )}
                        <span className="min-w-0 flex-1">{child.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </li>
      );
    }

    const className = `relative flex h-10 items-center gap-3 whitespace-nowrap rounded-xl px-3 text-[13.5px] font-medium transition-colors lg:h-11 lg:w-full lg:px-3.5 lg:text-[14px] ${
      isActive
        ? "bg-app-primary text-white shadow-[0_4px_14px_rgba(37,99,235,0.28)]"
        : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
    }`;

    return (
      <li key={item.id}>
        <Link
          href={item.href}
          aria-label={t(`nav.${item.id}`)}
          aria-current={isActive ? "page" : undefined}
          className={className}
        >
          <item.icon
            className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-white" : ""}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">{t(`nav.${item.id}`)}</span>
          {item.id === "notifications" && unreadCount > 0 && (
            <span
              className={`ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold tabular-nums ${
                isActive ? "bg-white text-app-primary" : "bg-rose-500 text-white"
              }`}
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <aside className="relative z-20 flex w-full min-w-0 max-w-full overflow-hidden border-b border-app-border bg-app-surface lg:min-h-screen lg:flex-col lg:border-b-0 lg:border-r">
      <Link
        href="/platforms"
        className="flex h-[68px] shrink-0 items-center gap-2.5 px-3.5 lg:h-[72px] lg:px-5"
        aria-label="Martech100 Platform Hub"
      >
        <LogoMark className="h-8 w-10 shrink-0" />
        <span className="hidden leading-tight sm:block">
          <span className="block text-[16px] font-bold tracking-[-0.02em] text-app-ink">
            Martech100
          </span>
          <span className="block text-[11px] font-medium text-app-ink-muted">
            Control Center
          </span>
        </span>
      </Link>

      <nav
        className="flex min-w-0 flex-1 items-center overflow-x-auto px-1.5 lg:block lg:px-3.5 lg:pt-2"
        aria-label={t("navAriaLabel")}
      >
        <p className="mb-1.5 hidden px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-app-ink-muted lg:block">
          Điều hành
        </p>
        <ul className="flex gap-1 lg:block lg:space-y-1">
          {workspaceItems.map(renderNavItem)}
        </ul>

        <div className="mx-1.5 my-4 hidden h-px bg-app-border lg:block" />
        <p className="mb-1.5 hidden px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-app-ink-muted lg:block">
          Hệ thống
        </p>
        <ul className="ml-1 flex gap-1 lg:ml-0 lg:block lg:space-y-1">
          {accountHubNav.map(renderNavItem)}
        </ul>
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 px-2 lg:mt-auto lg:flex-col lg:items-stretch lg:gap-2 lg:border-t lg:border-app-border lg:p-3.5">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
          title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-app-border bg-app-canvas text-app-ink-muted transition hover:border-blue-300 hover:text-app-ink lg:h-10 lg:w-full lg:justify-start lg:gap-2.5 lg:px-3 lg:text-[13px] lg:font-medium"
        >
          {theme === "dark" ? (
            <LuSun className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <LuMoon className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="hidden lg:inline">
            {theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
          </span>
        </button>

        <div className="flex items-center gap-1.5 rounded-xl border border-app-border bg-app-canvas/80 p-1 lg:gap-2 lg:p-2">
          <Link
            href="/account"
            aria-label={user?.name ?? t("defaultAccountName")}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-app-primary text-sm font-bold text-white lg:h-9 lg:w-9">
              {initial}
            </span>
            <span className="hidden min-w-0 flex-1 lg:block">
              <span className="block truncate text-[13.5px] font-semibold text-app-ink">
                {user?.name ?? t("defaultAccountName")}
              </span>
              <span className="block truncate text-[11.5px] text-app-ink-muted">
                {loggingOut ? t("loggingOut") : user?.username}
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={loggingOut}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-app-ink-muted transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
            title={t("signOut")}
            aria-label={t("signOut")}
          >
            <LuLogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
