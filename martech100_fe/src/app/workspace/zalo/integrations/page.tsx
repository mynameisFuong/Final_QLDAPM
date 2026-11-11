"use client";

import { Suspense, useState } from "react";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { EmptyState, PageHeader } from "@/app/workspace/components";
import { ZaloOAuthCallbackNotice } from "./zalo-oauth-callback-notice";
import { ZaloPersonalCard } from "./zalo-personal-card";

export default function IntegrationsPage() {
  const t = useTranslations("workspaceZaloDashboard.integrations");
  const [searchValue, setSearchValue] = useState("");
  const needle = searchValue.trim().toLowerCase();
  const showPersonal = !needle || t("searchPersonalKeywords").includes(needle);

  return (
    <DashboardShell
      platform="zalo"
      activeItem="integrations"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
    >
      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 sm:py-6 lg:px-7">
        <div className="mb-5">
          <PageHeader
            title={t("pageTitle")}
            description={t("pageDescription")}
          />
        </div>

        {/* useSearchParams needs a Suspense boundary during prerender. */}
        <Suspense fallback={null}>
          <ZaloOAuthCallbackNotice />
        </Suspense>

        <section aria-labelledby="zalo-methods" className="dashboard-stagger">
          <h2
            id="zalo-methods"
            className="text-[15px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100"
          >
            {t("sectionHeading")}
          </h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
            {t("sectionDescription")}
          </p>
          {showPersonal ? (
            <div className="mt-4 grid min-w-0 grid-cols-1 gap-4">
              <ZaloPersonalCard />
            </div>
          ) : (
            <div className="mt-4">
              <EmptyState
                compact
                title={t("notFoundTitle")}
                description={t("notFoundDescription")}
              />
            </div>
          )}
        </section>
      </main>
    </DashboardShell>
  );
}
