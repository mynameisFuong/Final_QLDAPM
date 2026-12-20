import { apiFetch } from "@/lib/api-client";
import type { YouTubeChannel } from "./youtube-types";

export type YouTubeSyncFailure = {
  channel: string;
  stage: "videos" | "analytics";
};

/** A fulfilled HTTP request can still carry an unsuccessful Analytics status. */
export async function syncYouTubeReport(
  channelId: string,
  channels: YouTubeChannel[],
): Promise<YouTubeSyncFailure[]> {
  const failures: YouTubeSyncFailure[] = [];
  const targets =
    channelId && channelId !== "all"
      ? channels.filter((ch) => ch.id === channelId)
      : channels;
  const tasks: Array<{
    channel: string;
    stage: "videos" | "analytics";
    promise: Promise<unknown>;
  }> = [];
  if (channelId && channelId !== "all") {
    tasks.push({
      channel: targets[0]?.title ?? channelId,
      stage: "videos",
      promise: apiFetch(
        `youtube/channels/${encodeURIComponent(channelId)}/sync`,
        { method: "POST" },
      ),
    });
  } else {
    const summary = await apiFetch<{ failed: Array<{ title: string }> }>(
      "youtube/sync",
      { method: "POST" },
    );
    failures.push(
      ...summary.failed.map((ch) => ({
        channel: ch.title,
        stage: "videos" as const,
      })),
    );
  }
  for (const channel of targets.filter(
    (ch) => ch.managementStatus === "CONNECTED",
  )) {
    tasks.push({
      channel: channel.title,
      stage: "analytics",
      promise: apiFetch(
        `youtube/channels/${encodeURIComponent(channel.id)}/analytics/sync?days=90`,
        { method: "POST" },
      ),
    });
  }
  const results = await Promise.allSettled(tasks.map((task) => task.promise));
  results.forEach((result, index) => {
    const analyticsUnavailable =
      result.status === "fulfilled" &&
      tasks[index].stage === "analytics" &&
      (result.value as { status?: string } | null)?.status !== "ready";
    if (result.status === "rejected" || analyticsUnavailable)
      failures.push({
        channel: tasks[index].channel,
        stage: tasks[index].stage,
      });
  });
  return failures;
}
