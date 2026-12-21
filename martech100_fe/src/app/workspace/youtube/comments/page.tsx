import { Suspense } from "react";
import { YouTubeCommentsDashboard } from "../youtube-comments-dashboard";

export default function YouTubeCommentsPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen bg-app-canvas p-6 text-sm text-app-ink-muted">
          Đang tải bình luận YouTube…
        </div>
      }
    >
      <YouTubeCommentsDashboard />
    </Suspense>
  );
}
