"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { LuLink2, LuShieldCheck } from "react-icons/lu";
import { ZaloPersonalCard } from "@/app/workspace/zalo/integrations/zalo-personal-card";
import { ZaloOAuthCard } from "@/app/workspace/zalo/integrations/zalo-oauth-card";
import { ZaloOAuthCallbackNotice } from "@/app/workspace/zalo/integrations/zalo-oauth-callback-notice";
import type { Platform } from "./connection-sources";

const FacebookSettings = dynamic(() =>
  import("@/app/workspace/facebook/settings/facebook-settings-client").then(
    (module) => module.FacebookSettingsClient,
  ),
);
const FacebookPageAccess = dynamic(() =>
  import("@/app/workspace/facebook/page-access/page-access-dashboard").then(
    (module) => module.PageAccessDashboard,
  ),
);
const TikTokAccounts = dynamic(() =>
  import("@/app/workspace/tiktok/accounts/tiktok-accounts-loader").then(
    (module) => module.TikTokAccountsLoader,
  ),
);
const YouTubeConnections = dynamic(() =>
  import("@/app/workspace/youtube/connections/youtube-connections-panel").then(
    (module) => module.YouTubeConnectionsPanel,
  ),
);

export function ConnectionManager({ platform }: { platform: Platform }) {
  const params = useSearchParams();
  const { user } = useAuth();
  const t = useTranslations("platforms.connections");

  switch (platform) {
    case "facebook": {
      const canReviewAccess = user?.role === "admin";
      const access = canReviewAccess && params.get("access") === "1";
      const activeFilter = params.get("platform") || "all";
      const baseHref = `/platforms/connections?platform=${encodeURIComponent(activeFilter)}&manage=facebook`;

      return (
        <div className="space-y-5">
          {canReviewAccess && (
            <div
              role="tablist"
              aria-label={t("facebookConnection")}
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-app-border bg-app-raised p-1 shadow-xs"
            >
              <Link
                role="tab"
                aria-selected={!access}
                href={baseHref}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  !access
                    ? "bg-[#1877F2] text-white shadow-xs"
                    : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
                }`}
              >
                <LuLink2 className="size-3.5" aria-hidden="true" />
                {t("facebookConnection")}
              </Link>
              <Link
                role="tab"
                aria-selected={access}
                href={`${baseHref}&access=1`}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  access
                    ? "bg-[#1877F2] text-white shadow-xs"
                    : "text-app-ink-muted hover:bg-app-muted hover:text-app-ink"
                }`}
              >
                <LuShieldCheck className="size-3.5" aria-hidden="true" />
                {t("facebookAccess")}
              </Link>
            </div>
          )}
          {access ? (
            <FacebookPageAccess />
          ) : (
            <FacebookSettings
              callbackConnected={params.get("connected") === "true"}
              callbackError={params.get("error") ?? undefined}
            />
          )}
        </div>
      );
    }
    case "tiktok":
      return <TikTokAccounts />;
    case "youtube":
      return <YouTubeConnections />;
    case "zalo":
      return (
        <div className="grid min-w-0 gap-4">
          <ZaloOAuthCallbackNotice />
          <ZaloPersonalCard />
          <ZaloOAuthCard hideWhenUnconfigured />
        </div>
      );
  }
}
