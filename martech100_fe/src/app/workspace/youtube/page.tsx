import { redirectToConnections, type ConnectionQuery } from "@/app/platforms/connections/connection-route";
import { Suspense } from "react";
import { YouTubeReportsDashboard } from "./youtube-reports-dashboard";

export default async function YouTubePage({ searchParams }: {
  searchParams: Promise<ConnectionQuery>;
}) {
  const query = await searchParams;
  if (query.youtube === "connected" || query.youtube === "error") {
    redirectToConnections("youtube", query);
  }

  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải báo cáo YouTube…
        </p>
      }
    >
      <YouTubeReportsDashboard />
    </Suspense>
  );
}
