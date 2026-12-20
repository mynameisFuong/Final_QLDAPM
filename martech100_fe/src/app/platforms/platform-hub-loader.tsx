"use client";

import { useEffect, useState } from "react";
import { PlatformHub } from "./components/platform-hub";
import { mergePlatformOverview, type PlatformOverviewData } from "./platforms.config";

export function PlatformHubLoader() {
  const [overview, setOverview] = useState<PlatformOverviewData | null>(null);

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
  }, []);

  return (
    <PlatformHub
      platforms={mergePlatformOverview(overview?.platforms)}
      systemOverview={overview?.systemOverview ?? []}
      recentActivity={overview?.recentActivity ?? []}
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
