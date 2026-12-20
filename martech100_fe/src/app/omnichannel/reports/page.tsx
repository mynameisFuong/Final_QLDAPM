import { Suspense } from "react";
import { OmnichannelReportsDashboard } from "./omnichannel-reports-dashboard";

export const metadata = {
  title: "Báo cáo đa kênh · Martech100",
};

export default function OmnichannelReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f4f7fc] dark:bg-[#091124]" />
      }
    >
      <OmnichannelReportsDashboard />
    </Suspense>
  );
}
