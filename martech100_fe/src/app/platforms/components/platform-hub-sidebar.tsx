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
              className={`group relative flex min-h-11 w-full items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-[13.5px] font-medium leading-snug transition-colors ${
                isActive
                  ? "border-sky-300/80 bg-[#EAF5FF] font-semibold text-[#0369A1] shadow-[0_2px_8px_rgba(14,165,233,0.10)] dark:border-sky-400/35 dark:bg-sky-500/14 dark:text-sky-100"
                  : isOpen
                    ? "border-app-border/70 bg-app-muted/65 text-app-ink"
                    : "border-transparent text-app-ink-muted hover:bg-app-muted/75 hover:text-app-ink"
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                  isActive
                    ? "bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_4px_12px_rgba(14,165,233,0.30)]"
                    : "bg-app-muted/80 text-app-ink-muted group-hover:bg-app-primary-soft group-hover:text-app-primary-ink"
                }`}
              >
                <item.icon className="h-[17px] w-[17px]" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">{t(`nav.${item.id}`)}</span>
              <LuChevronDown
                className={`h-4 w-4 shrink-0 text-app-ink-muted transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {isOpen && (
              <ul className="ml-[22px] mt-1.5 space-y-1 border-l-2 border-sky-200/85 pl-3.5 dark:border-sky-400/20">
                {subItems.map((child) => {
                  const childActive = isActive && currentSection === child.id;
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
                        {child.icon ? (
                          <PlatformIcon icon={child.icon} className="size-4 shrink-0" daylight />
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors ${
                              childActive ? "bg-app-primary" : "bg-app-ink-muted/35"
                            }`}
                          />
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

    const className = `group relative flex h-10 items-center gap-2.5 whitespace-nowrap rounded-xl border px-2.5 text-[13.5px] font-medium transition-colors lg:min-h-11 lg:w-full lg:px-2.5 lg:py-1.5 ${
      isActive
        ? "border-sky-300/80 bg-[#EAF5FF] font-semibold text-[#0369A1] shadow-[0_2px_8px_rgba(14,165,233,0.10)] dark:border-sky-400/35 dark:bg-sky-500/14 dark:text-sky-100"
        : "border-transparent text-app-ink-muted hover:bg-app-muted/75 hover:text-app-ink"
    }`;

    return (
      <li key={item.id}>
        <Link
          href={item.href}
          aria-label={t(`nav.${item.id}`)}
          aria-current={isActive ? "page" : undefined}
          className={className}
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
              isActive
                ? "bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_4px_12px_rgba(14,165,233,0.30)]"
                : "bg-app-muted/80 text-app-ink-muted group-hover:bg-app-primary-soft group-hover:text-app-primary-ink"
            }`}
          >
            <item.icon className="h-[17px] w-[17px]" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline">{t(`nav.${item.id}`)}</span>
          {item.id === "notifications" && unreadCount > 0 && (
            <span
              className={`ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-bold tabular-nums ${
                isActive ? "bg-app-primary text-white" : "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200"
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
    <div className="min-w-0">
    <aside className="relative z-20 flex w-full min-w-0 max-w-full overflow-hidden border-b border-app-border bg-app-surface lg:fixed lg:inset-y-0 lg:left-0 lg:w-[240px] lg:flex-col lg:border-b-0 lg:border-r">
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
          <span className="block text-xs font-medium text-app-ink-muted">
            Control Center
          </span>
        </span>
      </Link>

      <nav
        className="flex min-w-0 flex-1 items-center overflow-x-auto px-1.5 lg:block lg:min-h-0 lg:overflow-y-auto lg:px-3.5 lg:pt-2"
        aria-label={t("navAriaLabel")}
      >
        <p className="mb-2 hidden px-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-app-ink-muted lg:block">
          Điều hành
        </p>
        <ul className="flex gap-1 lg:block lg:space-y-1.5">
          {workspaceItems.map(renderNavItem)}
        </ul>

        <div className="mx-1.5 my-4 hidden h-px bg-app-border lg:block" />
        <p className="mb-2 hidden px-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-app-ink-muted lg:block">
          Hệ thống
        </p>
        <ul className="ml-1 flex gap-1 lg:ml-0 lg:block lg:space-y-1.5">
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

        <div
          className={`flex items-center gap-1.5 rounded-xl border p-1 transition-colors lg:gap-2 lg:p-2 ${
            activeItem === "account"
              ? "border-sky-300/80 bg-[#EAF5FF] dark:border-sky-400/35 dark:bg-sky-500/14"
              : "border-app-border bg-app-canvas/80"
          }`}
        >
          <Link
            href="/account"
            aria-label={user?.name ?? t("defaultAccountName")}
            aria-current={activeItem === "account" ? "page" : undefined}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-sm font-bold text-white shadow-[0_3px_10px_rgba(14,165,233,0.28)] lg:h-9 lg:w-9">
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
    </div>
  );
}
