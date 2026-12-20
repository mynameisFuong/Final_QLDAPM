"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "@/context/AuthContext";
import type { IconType } from "react-icons";
import { LuBell, LuCircleUser, LuHouse, LuLink2, LuLogOut, LuSettings, LuUserRound, LuWebhook } from "react-icons/lu";
import { LogoMark } from "@/app/workspace/components/icons";
import { useNotifications } from "@/context/NotificationsContext";

type HubNavigationId = "platforms" | "connections" | "notifications" | "app" | "admins" | "account" | "settings";

const hubNavigation: Array<{ id: HubNavigationId; icon: IconType; href?: string; badge?: string }> = [
  { id: "platforms", icon: LuHouse, href: "/platforms" },
  { id: "connections", icon: LuLink2, href: "/platforms/connections?platform=all" },
  { id: "notifications", icon: LuBell, href: "/notifications" },
  { id: "app", icon: LuWebhook, href: "/app" },
  { id: "account", icon: LuCircleUser, href: "/account" },
  { id: "settings", icon: LuSettings, href: "/settings" },
];

export function PlatformHubSidebar({ activeItem = "platforms" }: { activeItem?: HubNavigationId }) {
  const t = useTranslations("platforms.sidebar");
  const { user, logout } = useAuth();
  const { unreadCount } = useNotifications();
  const [loggingOut, setLoggingOut] = useState(false);
  const initial = (user?.name || user?.username || "M").charAt(0).toUpperCase();

  const navigation = useMemo(() => {
    if (user?.role !== "admin") return hubNavigation;
    const items = [...hubNavigation];
    items.splice(4, 0, { id: "admins", icon: LuUserRound, href: "/admin/users" });
    return items;
  }, [user?.role]);

  const signOut = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <aside className="hub-sidebar relative z-20 flex border-b border-app-border bg-app-canvas/95 backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#081221]/85 lg:min-h-screen lg:flex-col lg:border-b-0 lg:border-r">
      <Link href="/platforms" className="flex h-[72px] items-center gap-3 px-4 lg:h-[84px] lg:px-6" aria-label="Martech100 Platform Hub">
        <LogoMark className="h-9 w-11 shrink-0 [filter:drop-shadow(0_0_8px_rgba(59,130,246,.55))]" />
        <span className="hidden leading-tight sm:block">
          <span className="block text-[17px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-white">Martech100</span>
          <span className="mt-0.5 block text-[12px] text-slate-600 dark:text-slate-400">Control Center</span>
        </span>
      </Link>

      <nav className="flex flex-1 items-center overflow-x-auto px-2 lg:block lg:px-4 lg:pt-2" aria-label={t("navAriaLabel")}>
        <ul className="flex gap-1 lg:block lg:space-y-2.5">
          {navigation.map((item) => {
            const isActive = item.id === activeItem;
            const content = (
              <>
                <item.icon className={`h-5 w-5 shrink-0 ${isActive ? "text-white" : "text-app-ink-muted dark:text-slate-300"}`} aria-hidden="true" />
                <span className="hidden sm:inline">{t(`nav.${item.id}`)}</span>
                {item.id === "notifications" && unreadCount > 0 && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white shadow-[0_0_10px_rgba(244,63,94,.5)]">{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </>
            );
            const className = `relative flex h-10 items-center gap-3.5 whitespace-nowrap rounded-xl px-3 text-[13px] transition lg:h-12 lg:w-full lg:px-4 lg:text-[16px] ${isActive ? "app-nav-active border font-semibold" : item.href ? "text-app-ink-muted hover:bg-app-raised hover:text-app-ink dark:text-slate-300/85 dark:hover:bg-white/[0.06] dark:hover:text-white" : "cursor-default text-slate-500 dark:text-slate-300/60"}`;

            return (
              <li key={item.id}>
                {item.href ? (
                  <Link href={item.href} aria-label={t(`nav.${item.id}`)} aria-current={isActive ? "page" : undefined} className={className}>
                    {content}
                  </Link>
                ) : (
                  <button type="button" disabled className={className}>
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="hub-profile m-2 ml-auto flex items-center gap-3 rounded-2xl border border-app-border bg-app-muted p-2.5 text-left dark:border-sky-300/15 dark:bg-white/[0.035] lg:m-3 lg:mt-auto lg:w-[calc(100%-1.5rem)]">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-500/40 bg-[#111827] text-lg font-semibold text-white">{initial}</span>
        <span className="hidden min-w-0 flex-1 lg:block">
          <span className="block truncate text-[15px] font-semibold text-[#17243D] dark:text-slate-100">{user?.name ?? t("defaultAccountName")}</span>
          <span className="mt-0.5 block truncate text-[12px] text-slate-600 dark:text-slate-400">{loggingOut ? t("loggingOut") : user?.username}</span>
        </span>
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={loggingOut}
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-600 transition hover:bg-white/40 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200 disabled:opacity-50 lg:flex"
          title={t("signOut")}
          aria-label={t("signOut")}
        >
          <LuLogOut className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
