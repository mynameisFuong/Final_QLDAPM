import { Suspense } from "react";
import { InboxDashboard } from "./inbox-dashboard";

export default function FacebookInboxPage() {
  // useSearchParams needs a Suspense boundary during prerender.
  return (
    <Suspense fallback={null}>
      <InboxDashboard />
    </Suspense>
  );
}
