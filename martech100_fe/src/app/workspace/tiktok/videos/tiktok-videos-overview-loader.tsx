"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import {
  TikTokVideosOverview,
  type TikTokAllVideosResponse,
} from "./tiktok-videos-overview";

export function TikTokVideosOverviewLoader() {
  const t = useTranslations("workspaceTiktok.videosOverview");
  const u = useTranslations("workspaceTiktok.unified");
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [initialVideos, setInitialVideos] = useState<TikTokAllVideosResponse>({
    videos: [],
    hasMore: false,
    total: 0,
  });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      apiFetch<AccountsResponse>("tiktok/accounts"),
      apiFetch<TikTokAllVideosResponse>("tiktok/videos"),
    ]).then(([accountsResult, videosResult]) => {
      if (cancelled) return;
      if (accountsResult.status === "fulfilled") {
        setAccounts(accountsResult.value.accounts);
      } else {
        setLoadError(
          accountsResult.reason instanceof ApiError ||
            accountsResult.reason instanceof Error
            ? accountsResult.reason.message
            : u("loadError"),
        );
      }
      if (videosResult.status === "fulfilled") {
        setInitialVideos(videosResult.value);
      } else {
        setLoadError(
          videosResult.reason instanceof ApiError ||
            videosResult.reason instanceof Error
            ? videosResult.reason.message
            : t("loadError"),
        );
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [t, u]);

  if (!ready)
    return (
      <div
        role="status"
        aria-busy="true"
        className="m-6 h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800"
      />
    );
  return (
    <TikTokVideosOverview
      accounts={accounts}
      initialVideos={initialVideos}
      initialError={loadError}
    />
  );
}
