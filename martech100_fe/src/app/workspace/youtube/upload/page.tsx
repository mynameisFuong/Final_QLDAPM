import { Suspense } from "react";
import { YouTubeUploadDashboard } from "../youtube-upload-dashboard";

export default function YouTubeUploadPage() {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-6 text-sm text-slate-400">
          Đang tải trang đăng video YouTube…
        </p>
      }
    >
      <YouTubeUploadDashboard />
    </Suspense>
  );
}
