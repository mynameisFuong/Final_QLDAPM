import { Suspense } from "react";
import { YouTubeGrowthDashboard } from "./youtube-growth-dashboard";

export default function YouTubeGrowthPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải so sánh kênh YouTube…
        </p>
      }
    >
      <YouTubeGrowthDashboard />
    </Suspense>
  );
}
