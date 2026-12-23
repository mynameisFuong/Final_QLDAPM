"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { startZaloOAuth } from "@/services/integrations";
import { AlertIcon, CheckIcon } from "@/app/workspace/components/icons";
import { LoadingSpinner } from "./zalo-shared";

/** Backend callback codes — see ZaloOAuthController.respond. Maps to keys in
 * the `workspaceZalo.oauthCallbackNotice` translation namespace. */
const ERROR_MESSAGE_KEYS: Record<string, string> = {
  zalo_permission_denied: "permissionDenied",
  zalo_state_invalid: "stateInvalid",
  zalo_api_501: "api501",
  zalo_oauth_failed: "oauthFailed",
};

/**
 * Marks that we already tried one silent retry for the current login
 * attempt. The state/PKCE verifier the retry asked for is itself one-time —
 * there is nothing to "refresh" in place — so this is a fresh authorization
 * URL, not a repair of the old one. Guards against looping forever if
 * retrying keeps failing (e.g. the app itself is misconfigured).
 */
const AUTO_RETRY_FLAG = "zalo-oauth:auto-retried";

/**
 * Reports the outcome of the official Zalo OAuth round trip.
 *
 * The backend callback sends the browser back here with `?connected=true` or
 * `?error=<code>`; this reads it, then strips the param so a refresh does not
 * replay a stale result.
 *
 * `zalo_state_invalid` means the user took longer than the state TTL to
 * finish logging in on Zalo's own page — one retry is attempted silently
 * (new authorization URL, fresh redirect) before falling back to asking the
 * user to click "Kết nối bằng Zalo" again.
 */
export function ZaloOAuthCallbackNotice() {
  const t = useTranslations("workspaceZalo.oauthCallbackNotice");
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [notice, setNotice] = useState<
    { kind: "success" | "error" | "retrying"; message: string } | null
  >(null);

  const connected = searchParams.get("connected");
  const error = searchParams.get("error");

  useEffect(() => {
    if (!connected && !error) return;
    const query = new URLSearchParams(window.location.search);
    query.delete("connected");
    query.delete("error");
    const returnTo = query.size ? `${pathname}?${query}` : pathname;

    if (connected === "true") {
      sessionStorage.removeItem(AUTO_RETRY_FLAG);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the result lives in the URL the OAuth callback redirected to
      setNotice({
        kind: "success",
        message: t("connectedSuccess"),
      });
      router.replace(returnTo);
      return;
    }

    if (error === "zalo_state_invalid" && !sessionStorage.getItem(AUTO_RETRY_FLAG)) {
      sessionStorage.setItem(AUTO_RETRY_FLAG, "1");
      setNotice({
        kind: "retrying",
        message: t("retrying"),
      });
      router.replace(returnTo);
      void startZaloOAuth()
        .then(({ authorizationUrl }) => {
          window.location.href = authorizationUrl;
        })
        .catch(() => {
          sessionStorage.removeItem(AUTO_RETRY_FLAG);
          setNotice({ kind: "error", message: t(ERROR_MESSAGE_KEYS.zalo_state_invalid) });
        });
      return;
    }

    sessionStorage.removeItem(AUTO_RETRY_FLAG);
    setNotice({
      kind: "error",
      message: t(ERROR_MESSAGE_KEYS[error ?? ""] ?? ERROR_MESSAGE_KEYS.zalo_oauth_failed),
    });
    router.replace(returnTo);
  }, [connected, error, pathname, router, t]);

  if (!notice) return null;

  return (
    <div
      role={notice.kind === "error" ? "alert" : "status"}
      className={`dashboard-reveal mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-[13px] leading-5 ${
        notice.kind === "success"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
          : notice.kind === "retrying"
            ? "border-[#E4EAF3] bg-[#F7F9FE] text-[#475569] dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300"
            : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300"
      }`}
    >
      {notice.kind === "success" ? (
        <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
      ) : notice.kind === "retrying" ? (
        <LoadingSpinner className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <span className="min-w-0 flex-1">{notice.message}</span>
      {notice.kind !== "retrying" && (
        <button
          type="button"
          onClick={() => setNotice(null)}
          className="shrink-0 text-[12px] font-semibold underline hover:no-underline"
        >
          {t("close")}
        </button>
      )}
    </div>
  );
}
