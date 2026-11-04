import { apiFetch } from "@/lib/api-client";

export type TikTokSyncJob = {
  id: string;
  status: "running" | "completed" | "partial" | "failed";
  total: number;
  completed: number;
  succeeded: number;
  currentAccount: string | null;
  failed: Array<{ openId: string; displayName: string }>;
  startedAt: string;
  finishedAt: string | null;
};

type StartResponse = {
  accepted?: boolean;
  reused?: boolean;
  job?: TikTokSyncJob;
  error?: string;
};

type StatusResponse = {
  job: TikTokSyncJob | null;
  status?: "idle";
  error?: string;
};

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

export async function syncAllTikTok({
  adminId,
  onProgress,
}: {
  adminId?: string;
  onProgress?: (job: TikTokSyncJob) => void;
} = {}) {
  const statusQuery = adminId ? `?adminId=${encodeURIComponent(adminId)}` : "";
  const started = await apiFetch<StartResponse>("tiktok/sync", {
    method: "POST",
    body: JSON.stringify(adminId ? { adminId } : {}),
  });
  if (!started.job)
    throw new Error(started.error || "Không thể bắt đầu đồng bộ TikTok.");

  let job = started.job;
  onProgress?.(job);
  const deadline = Date.now() + 30 * 60_000;
  let temporaryFailures = 0;
  while (job.status === "running") {
    if (Date.now() >= deadline)
      throw new Error(
        "Đồng bộ vẫn đang chạy quá 30 phút. Bạn có thể tải lại trang để kiểm tra trạng thái.",
      );
    await wait(2_000);
    try {
      const payload = await apiFetch<StatusResponse>(`tiktok/sync/status${statusQuery}`);
      if (!payload.job)
        throw new Error(
          "Backend đã khởi động lại trong lúc đồng bộ. Vui lòng bấm đồng bộ lại.",
        );
      job = payload.job;
      temporaryFailures = 0;
      onProgress?.(job);
    } catch (error) {
      temporaryFailures += 1;
      if (temporaryFailures >= 3) throw error;
    }
  }
  if (job.status === "failed")
    throw new Error("Job đồng bộ TikTok kết thúc không thành công.");
  return job;
}
