"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  FACEBOOK_TOKEN_EXPIRED_EVENT,
  type FacebookTokenExpiredDetail,
} from "@/lib/api-client";

/**
 * One global prompt for "your Facebook link needs attention".
 *
 * Any apiFetch that receives 401 FACEBOOK_TOKEN_EXPIRED emits the event this
 * listens for, so dashboards don't each need their own reconnect UI.
 */
export function FacebookTokenBanner() {
  const t = useTranslations("components.facebookTokenBanner");
  const pathname = usePathname();
  const [detail, setDetail] = useState<FacebookTokenExpiredDetail | null>(null);

  useEffect(() => {
    const onExpired = (event: Event) => {
      setDetail((event as CustomEvent<FacebookTokenExpiredDetail>).detail);
    };

    window.addEventListener(FACEBOOK_TOKEN_EXPIRED_EVENT, onExpired);
    return () =>
      window.removeEventListener(FACEBOOK_TOKEN_EXPIRED_EVENT, onExpired);
  }, []);

  // Already on Settings? The page itself shows the connection state, so the
  // floating prompt would just be noise. Derived rather than cleared in an
  // effect, so navigating back out re-shows it without a re-fetch.
  if (!detail || pathname?.startsWith("/settings")) return null;

  const isNotConnected = detail.reason === "NOT_CONNECTED";

  return (
    <div
      role="alert"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-[0_10px_30px_rgba(120,80,0,0.18)] dark:border-amber-900 dark:bg-amber-950"
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 text-lg">
          ⚠
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {isNotConnected
              ? t("notConnectedTitle")
              : t("expiredTitle")}
          </p>
          <p className="mt-1 text-[13px] text-amber-800 dark:text-amber-300">
            {isNotConnected
              ? t("notConnectedDescription")
              : t("expiredDescription")}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              href="/platforms/connections?platform=facebook&manage=facebook"
              className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-3.5 text-[13px] font-semibold text-white transition hover:bg-amber-700"
            >
              {isNotConnected ? t("connectFacebook") : t("reconnect")}
            </Link>
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold text-amber-800 transition hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50"
            >
              {t("later")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
