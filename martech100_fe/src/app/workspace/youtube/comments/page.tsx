import { Suspense } from "react";
import { YouTubeCommentsDashboard } from "../youtube-comments-dashboard";

export default function YouTubeCommentsPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải bình luận YouTube…
        </p>
      }
    >
      <YouTubeCommentsDashboard />
    </Suspense>
  );
}
