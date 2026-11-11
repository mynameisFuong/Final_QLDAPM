"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import { TikTokAccountsDashboard } from "../tiktok-accounts-dashboard";

function first(value: string | null) {
  return value ?? undefined;
}

function TikTokAccountsContent() {
  const searchParams = useSearchParams();
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [configured, setConfigured] = useState(false);
  const [publicCrawl, setPublicCrawl] = useState({
    enabled: true,
    source: "davidteather/TikTok-Api",
    maxVideos: 100,
  });
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AccountsResponse>("tiktok/accounts")
      .then((result) => {
        if (cancelled) return;
        setAccounts(result.accounts);
        setConfigured(result.configured);
        if (result.publicCrawl) setPublicCrawl(result.publicCrawl);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof ApiError || error instanceof Error
              ? error.message
              : "Không thể đọc danh sách tài khoản TikTok.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <TikTokAccountsDashboard
      initialAccounts={accounts}
      configured={configured}
      publicCrawl={publicCrawl}
      loadError={loadError}
      connected={first(searchParams.get("connected")) === "1"}
      connectedAccount={first(searchParams.get("account"))}
      oauthError={first(searchParams.get("oauth_error"))}
    />
  );
}

export function TikTokAccountsLoader() {
  return (
    <Suspense fallback={null}>
      <TikTokAccountsContent />
    </Suspense>
  );
}
