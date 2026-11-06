"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { TikTokIcon } from "@/app/workspace/components/icons";
import { apiFetch, ApiError } from "@/lib/api-client";

type TikTokOverview = {
  lastSyncedAt?: string | null;
  summary: {
    accountCount: number;
    videoCount: number;
    views: number;
    interactions: number;
    followers: number;
  };
};

const numberFormat = new Intl.NumberFormat("vi-VN");

export function TikTokOverview() {
  const t = useTranslations("components.tiktokOverview");
  const [data, setData] = useState<TikTokOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const result = await apiFetch<TikTokOverview>("tiktok/marketing?days=30", {
          signal: controller.signal,
        });
        setData(result);
      } catch (caughtError) {
        if (controller.signal.aborted) return;
        setError(
          caughtError instanceof ApiError || caughtError instanceof Error ? caughtError.message : t("loadError"),
        );
      }
    }

    load();
    return () => controller.abort();
  }, [t]);

  return (
    <section className="mt-3.5 rounded-2xl border border-[#E4EAF4] bg-white p-5 dark:border-slate-800 dark:bg-[#111827]" aria-label={t("ariaLabel")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900">
            <TikTokIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#13213A] dark:text-white">{t("heading")}</h2>
            <p className="text-xs text-[#71819A] dark:text-slate-400">{t("description")}</p>
          </div>
        </div>
        <Link href="/workspace/tiktok/reports" className="text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400">
          {t("viewReportsLink")}
        </Link>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-sm text-rose-600 dark:text-rose-300">{error}</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {[
              [t("connectedAccounts"), data?.summary.accountCount],
              [t("videosInPeriod"), data?.summary.videoCount],
              [t("currentViews"), data?.summary.views],
              [t("currentInteractions"), data?.summary.interactions],
              [t("currentFollowers"), data?.summary.followers],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-[#E4EAF4] bg-[#F8FAFD] px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
                <p className="text-xs text-[#71819A] dark:text-slate-400">{label}</p>
                <p className="mt-1 text-xl font-bold text-[#13213A] dark:text-white">
                  {typeof value === "number" ? numberFormat.format(value) : "…"}
                </p>
              </div>
            ))}
          </div>
          {data && (
            <p className="mt-3 text-xs text-[#71819A] dark:text-slate-400">
              {data.lastSyncedAt
                ? t("lastSyncedAt", {
                    time: new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(data.lastSyncedAt)),
                  })
                : t("noSyncYet")}
            </p>
          )}
        </>
      )}
    </section>
  );
}
