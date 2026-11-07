"use client";

import { useEffect, useState } from "react";
import { PlatformHub } from "./components/platform-hub";
import { mergePlatformOverview, type PlatformOverviewData } from "./platforms.config";

export function PlatformHubLoader() {
  const [overview, setOverview] = useState<PlatformOverviewData | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    import("@/lib/platforms-overview-client")
      .then(({ getPlatformsOverview }) => getPlatformsOverview())
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch(() => {
        // Swallowed the same way the previous server-rendered version did —
        // the hub renders its default "disconnected / 0" state instead.
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PlatformHub
      platforms={mergePlatformOverview(overview?.platforms)}
      systemOverview={overview?.systemOverview ?? []}
      recentActivity={overview?.recentActivity ?? []}
      isLoading={isLoading}
    />
  );
}
