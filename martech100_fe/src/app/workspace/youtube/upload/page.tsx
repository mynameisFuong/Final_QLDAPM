import { Suspense } from "react";
import { YouTubeUploadDashboard } from "../youtube-upload-dashboard";

export default function YouTubeUploadPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="min-h-screen bg-app-canvas p-6 text-sm text-app-ink-muted">
          Đang tải trang đăng video YouTube…
        </div>
      }
    >
      <YouTubeUploadDashboard />
    </Suspense>
  );
}
