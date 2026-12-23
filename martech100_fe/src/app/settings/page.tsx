"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { IconType } from "react-icons";
import { LuBuilding2, LuPalette, LuSettings2, LuShieldCheck } from "react-icons/lu";
import { HubPageShell } from "@/app/components/ui-primitives";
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

  const selectTab = useCallback(
    (tab: TabId) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", tab);
      router.replace(`/settings?${params.toString()}`, { scroll: false });
    },
    [router, searchParams],
  );

  return (
    <HubPageShell
      activeItem="settings"
      activeSubSection={activeTab}
      title={t("title")}
      description={t("subtitle")}
      icon={LuSettings2}
      maxWidth="max-w-[1160px]"
      actions={
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/25 bg-app-success-soft px-3 py-1.5 text-xs font-semibold text-app-success">
          <LuShieldCheck className="h-4 w-4" aria-hidden="true" />
          {t("syncBadge")}
        </div>
      }
    >
      <div className="space-y-6">
        <nav
          aria-label={t("navLabel")}
          className="flex gap-1.5 overflow-x-auto rounded-2xl border border-app-border bg-app-surface p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] lg:hidden"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex min-w-fit flex-1 items-center gap-2.5 whitespace-nowrap rounded-xl px-4 py-2.5 text-left transition ${
                  isActive
                    ? "bg-app-primary-soft text-app-primary-ink ring-1 ring-app-primary/25"
                    : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{tab.label}</span>
                  <span className="hidden text-[11px] font-normal text-app-ink-muted md:block">
                    {tab.description}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <section className="min-w-0">
          <div className="mb-4">
            <h2 className="text-lg font-bold tracking-[-0.02em] text-app-ink">
              {activeTabInfo.label}
            </h2>
            <p className="mt-0.5 text-sm text-app-ink-muted">{activeTabInfo.description}</p>
          </div>
          {error && activeTab !== "organizations" && (
            <div className="mb-4">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {activeTab === "organizations" && <OrganizationsTab requestedOrg={searchParams.get("orgId")} requestId={searchParams.get("requestId")} />}
          {activeTab === "theme" && <ThemeTab preferences={preferences} onSaved={setPreferences} />}
          {activeTab === "system" && <SystemTab preferences={preferences} onSaved={setPreferences} />}
        </section>
      </div>
    </HubPageShell>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-app-canvas" />}>
      <SettingsContent />
    </Suspense>
  );
}
