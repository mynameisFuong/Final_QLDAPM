import { Suspense } from "react";
import { YouTubeVideosDashboard } from "../youtube-videos-dashboard";

export default function YouTubeVideosPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen bg-app-canvas p-6 text-sm text-app-ink-muted">
          Đang tải thư viện video YouTube…
        </div>
      }
    >
      <YouTubeVideosDashboard />
    </Suspense>
  );
}
