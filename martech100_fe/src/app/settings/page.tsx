"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { IconType } from "react-icons";
import { LuBuilding2, LuChevronRight, LuPalette, LuSettings2, LuShieldCheck } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { ApiError } from "@/lib/api-client";
import { getPreferences, type UserPreferences } from "@/services/settingsService";
import { useTheme } from "../theme";
import { OrganizationsTab } from "./organizations-tab";
import { SystemTab } from "./system-tab";
import { ThemeTab } from "./theme-tab";
import { ErrorNote } from "./ui";

const TAB_IDS = ["organizations", "theme", "system"] as const;

type TabId = (typeof TAB_IDS)[number];

const TAB_ICONS: Record<TabId, IconType> = {
  organizations: LuBuilding2,
  theme: LuPalette,
  system: LuSettings2,
};

function isTabId(value: string | null): value is TabId {
  return TAB_IDS.includes(value as TabId);
}

function SettingsContent() {
  const t = useTranslations("settings.page");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setMode } = useTheme();
  const tabParam = searchParams.get("tab");
  const activeTab: TabId = isTabId(tabParam) ? tabParam : "organizations";
  const TABS = TAB_IDS.map((id) => ({
    id,
    label: t(`tabs.${id}.label`),
    description: t(`tabs.${id}.description`),
    icon: TAB_ICONS[id],
  }));
  const activeTabInfo = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPreferences()
      .then((prefs) => {
        if (cancelled) return;
        setPreferences(prefs);
        // Cache the account preference locally as well, so the next page load
        // paints the correct theme before authentication finishes.
        setMode(prefs.theme);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : t("loadError"));
      });
    return () => {
      cancelled = true;
    };
  }, [setMode, t]);

  const selectTab = useCallback((tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  }, [router, searchParams]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F4F7FC] text-[#17243D] transition-colors dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.09),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.05),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="settings" />

        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[1180px]">
            <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1.5 text-xs font-medium text-[#71819A] dark:text-slate-500">
              <span>Martech100</span>
              <LuChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="text-[#354B6B] dark:text-slate-300">{t("title")}</span>
            </nav>

            <header className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-[0_0_24px_rgba(37,99,235,.10)] dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-300 dark:shadow-[0_0_24px_rgba(37,99,235,.15)]">
                    <LuSettings2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h1 className="text-[28px] font-bold tracking-[-0.035em] text-[#17243D] dark:text-white sm:text-[34px]">{t("title")}</h1>
                </div>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-[#64748B] dark:text-slate-400">
                  {t("subtitle")}
                </p>
              </div>
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/[0.07] dark:text-emerald-300">
                <LuShieldCheck className="h-4 w-4" aria-hidden="true" />
                {t("syncBadge")}
              </div>
            </header>

            <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
              <nav aria-label={t("navLabel")} className="rounded-2xl border border-[#DFE7F3] bg-white/90 p-2 shadow-[0_14px_40px_rgba(28,56,104,.08)] backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#091426]/75 dark:shadow-[0_18px_50px_rgba(0,0,0,.18)] lg:sticky lg:top-6">
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = tab.id === activeTab;
                  return (
                    <button key={tab.id} type="button" onClick={() => selectTab(tab.id)} aria-current={isActive ? "page" : undefined} className={`group flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition ${isActive ? "border-blue-400/35 bg-gradient-to-r from-blue-100 to-sky-50 shadow-[0_8px_24px_rgba(37,99,235,.10)] dark:from-blue-600/30 dark:to-sky-500/10 dark:shadow-[0_8px_24px_rgba(37,99,235,.14)]" : "border-transparent hover:bg-[#F1F5FB] dark:hover:bg-white/[0.045]"}`}>
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isActive ? "bg-blue-500 text-white shadow-[0_6px_16px_rgba(37,99,235,.3)]" : "bg-[#EEF2F8] text-[#71819A] group-hover:text-[#354B6B] dark:bg-white/[0.05] dark:text-slate-400 dark:group-hover:text-slate-200"}`}>
                        <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm font-semibold ${isActive ? "text-[#174EA6] dark:text-white" : "text-[#354B6B] dark:text-slate-300"}`}>{tab.label}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-[#8290A8] dark:text-slate-500">{tab.description}</span>
                      </span>
                      <LuChevronRight className={`h-4 w-4 shrink-0 transition ${isActive ? "translate-x-0.5 text-blue-300" : "text-slate-600"}`} aria-hidden="true" />
                    </button>
                  );
                })}
              </nav>

              <section className="min-w-0">
                <div className="mb-4">
                  <h2 className="text-xl font-bold tracking-[-0.02em] text-[#17243D] dark:text-white">{activeTabInfo.label}</h2>
                  <p className="mt-1 text-sm text-[#71819A] dark:text-slate-500">{activeTabInfo.description}</p>
                </div>
                {error && activeTab !== "organizations" && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
                {activeTab === "organizations" && <OrganizationsTab />}
                {activeTab === "theme" && <ThemeTab preferences={preferences} onSaved={setPreferences} />}
                {activeTab === "system" && <SystemTab preferences={preferences} onSaved={setPreferences} />}
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return <Suspense fallback={<div className="min-h-screen bg-[#F4F7FC] dark:bg-[#030817]" />}><SettingsContent /></Suspense>;
}
