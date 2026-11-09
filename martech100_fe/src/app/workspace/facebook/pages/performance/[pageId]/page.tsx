"use client";

import { Suspense, use } from "react";
import { PagesInsightsDashboard } from "../pages-dashboard";

/**
 * Same dashboard as /pages, pre-scoped to one Fanpage via the route. The
 * scope dropdown is hidden here since the Page is already fixed by the URL.
 */
export default function PageInsightsDetail({
  params,
}: {
  params: Promise<{ pageId: string }>;
}) {
  const { pageId } = use(params);
  return (
    <Suspense>
      <PagesInsightsDashboard initialPageId={pageId} />
    </Suspense>
  );
}
