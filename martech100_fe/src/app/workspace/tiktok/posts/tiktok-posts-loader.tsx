"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import { TikTokPostComposer } from "./tiktok-post-composer";

export function TikTokPostsLoader() {
  const t = useTranslations("workspaceTiktok.unified");
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AccountsResponse>("tiktok/accounts")
      .then((result) => {
        if (cancelled) return;
        if (!Array.isArray(result.accounts)) {
          throw new Error(t("loadError"));
        }
        setAccounts(result.accounts);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof ApiError || error instanceof Error
              ? error.message
              : t("loadError"),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  return <TikTokPostComposer accounts={accounts} loadError={loadError} />;
}
