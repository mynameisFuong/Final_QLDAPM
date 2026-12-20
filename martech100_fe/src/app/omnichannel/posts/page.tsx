import { Suspense } from "react";
import { OmnichannelPostsDashboard } from "./omnichannel-posts-dashboard";

export const dynamic = "force-dynamic";

export default function OmnichannelPostsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F8FD] dark:bg-[#060E1B]" />
      }
    >
      <OmnichannelPostsDashboard />
    </Suspense>
  );
}
