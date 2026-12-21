import { Suspense } from "react";
import { OmnichannelInboxDashboard } from "./omnichannel-inbox-dashboard";

export default function OmnichannelPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-app-canvas" />}>
      <OmnichannelInboxDashboard />
    </Suspense>
  );
}
