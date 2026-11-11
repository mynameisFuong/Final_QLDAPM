"use client";

import { Suspense } from "react";
import { PagesInsightsDashboard } from "./pages-dashboard";

export default function PagesInsightsPage() {
  return (
    <Suspense>
      <PagesInsightsDashboard />
    </Suspense>
  );
}
