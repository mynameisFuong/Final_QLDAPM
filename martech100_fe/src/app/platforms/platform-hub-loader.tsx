"use client";

import { useEffect, useState } from "react";
import { PlatformHub } from "./components/platform-hub";
import { mergePlatformOverview, type PlatformOverviewData } from "./platforms.config";

export function PlatformHubLoader() {
  const [overview, setOverview] = useState<PlatformOverviewData | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    import("@/lib/platforms-overview-client")
      .then(({ getPlatformsOverview }) => getPlatformsOverview(setOverview, controller.signal))
      .catch(() => {
        // Individual API failures are represented in each card's status.
      });
    return () => {
      controller.abort();
    };
  }, [reloadNonce]);

  return (
    <PlatformHub
      platforms={mergePlatformOverview(overview?.platforms)}
      systemOverview={overview?.systemOverview ?? []}
      recentActivity={overview?.recentActivity ?? []}
      onRetryOverview={() => setReloadNonce((n) => n + 1)}
      loadingPlatforms={{
        facebook: !overview?.platforms.facebook,
        zalo: !overview?.platforms.zalo,
        tiktok: !overview?.platforms.tiktok,
        youtube: !overview?.platforms.youtube,
        web: false,
      }}
    />
  );
}
