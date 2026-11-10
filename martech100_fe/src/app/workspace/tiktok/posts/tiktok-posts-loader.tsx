"use client";

import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import { TikTokPostComposer } from "./tiktok-post-composer";

export function TikTokPostsLoader() {
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AccountsResponse>("tiktok/accounts")
      .then((result) => {
        if (cancelled) return;
        if (!Array.isArray(result.accounts)) {
          throw new Error("API trả về danh sách tài khoản TikTok không hợp lệ.");
        }
        setAccounts(result.accounts);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof ApiError || error instanceof Error
              ? error.message
              : "Không tải được tài khoản TikTok.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <TikTokPostComposer accounts={accounts} loadError={loadError} />;
}
