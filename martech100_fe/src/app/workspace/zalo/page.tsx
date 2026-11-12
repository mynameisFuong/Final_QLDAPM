import { Suspense } from "react";
import { ZaloInboxDashboard } from "./zalo-inbox-dashboard";

export default function ZaloInboxPage() {
  // useSearchParams needs a Suspense boundary during prerender.
  return (
    <Suspense fallback={null}>
      <ZaloInboxDashboard />
    </Suspense>
  );
}
