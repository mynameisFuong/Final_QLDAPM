import { Suspense } from "react";
import { YouTubeGrowthDashboard } from "./youtube-growth-dashboard";

export default function YouTubeGrowthPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen bg-app-canvas p-6 text-sm text-app-ink-muted">
          Đang tải so sánh kênh YouTube…
        </div>
      }
    >
      <YouTubeGrowthDashboard />
    </Suspense>
  );
}
