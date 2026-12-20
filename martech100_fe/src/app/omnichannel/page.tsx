import { Suspense } from "react";
import { OmnichannelInboxDashboard } from "./omnichannel-inbox-dashboard";

export default function OmnichannelPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F5F7FB] dark:bg-[#060B18]" />}>
      <OmnichannelInboxDashboard />
    </Suspense>
  );
}
