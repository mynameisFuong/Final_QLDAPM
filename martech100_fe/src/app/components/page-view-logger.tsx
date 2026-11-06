"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";

/**
 * Records a page-view activity log entry whenever the path (or its search
 * params) changes, for any signed-in user. Mounted once in the root layout
 * so it covers every route automatically — a new page added later needs no
 * extra wiring here.
 *
 * Fire-and-forget: never blocks navigation, never surfaces an error to the
 * user. The backend itself also never lets this fail a request it's part of.
 */
export function PageViewLogger() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isAuthenticated } = useAuth();
  const lastLoggedPath = useRef<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !pathname) return;
    const query = searchParams.toString();
    const fullPath = query ? `${pathname}?${query}` : pathname;
    if (lastLoggedPath.current === fullPath) return;
    const referrer = lastLoggedPath.current ?? undefined;
    lastLoggedPath.current = fullPath;

    void apiFetch("activity/page-view", {
      method: "POST",
      body: JSON.stringify({ path: fullPath, referrer }),
    }).catch(() => {
      // Best-effort — a dropped page-view log is never worth bothering the user about.
    });
  }, [pathname, searchParams, isAuthenticated]);

  return null;
}
