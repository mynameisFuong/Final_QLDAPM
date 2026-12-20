import { Suspense } from "react";
import { YouTubeVideosDashboard } from "../youtube-videos-dashboard";

export default function YouTubeVideosPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải thư viện video YouTube…
        </p>
      }
    >
      <YouTubeVideosDashboard />
    </Suspense>
  );
}
