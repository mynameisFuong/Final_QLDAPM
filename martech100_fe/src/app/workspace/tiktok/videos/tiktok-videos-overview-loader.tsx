"use client";

import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import {
  TikTokVideosOverview,
  type TikTokAllVideosResponse,
} from "./tiktok-videos-overview";

export function TikTokVideosOverviewLoader() {
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [initialVideos, setInitialVideos] = useState<TikTokAllVideosResponse>({
    videos: [],
    hasMore: false,
    total: 0,
  });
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
          accountsResult.reason instanceof ApiError || accountsResult.reason instanceof Error
            ? accountsResult.reason.message
            : "Không thể đọc danh sách tài khoản TikTok.",
        );
      }
      if (videosResult.status === "fulfilled") {
        setInitialVideos(videosResult.value);
      } else {
        setLoadError(
          videosResult.reason instanceof ApiError || videosResult.reason instanceof Error
            ? videosResult.reason.message
            : "Không thể đọc danh sách video TikTok.",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <TikTokVideosOverview
      accounts={accounts}
      initialVideos={initialVideos}
      initialError={loadError}
    />
  );
}
