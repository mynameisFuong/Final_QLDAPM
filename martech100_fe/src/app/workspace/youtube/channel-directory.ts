import { apiFetch } from "@/lib/api-client";
import type { YouTubeChannel } from "./youtube-types";

export type YouTubeConnectionOption = {
  channelId: string;
  title: string;
  handle: string | null;
  thumbnail: string | null;
};

async function allPages<T>(
  path: string,
  key: "channels" | "connections",
  signal?: AbortSignal,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  while (true) {
    const result = await apiFetch<{
      channels?: T[];
      connections?: T[];
      hasMore?: boolean;
    }>(`${path}?page=${page}`, { signal });
    signal?.throwIfAborted();
    const batch = result[key] ?? [];
    items.push(...batch);
    if (!result.hasMore) return items;
    // A malformed pagination response must not silently truncate the picker or loop forever.
    if (!batch.length) throw new Error("Invalid YouTube pagination response");
    page++;
  }
}

export const loadYouTubeChannelDirectory = (signal?: AbortSignal) =>
  allPages<YouTubeChannel>("youtube/channels", "channels", signal);
export const loadYouTubeConnectionDirectory = (signal?: AbortSignal) =>
  allPages<YouTubeConnectionOption>(
    "youtube/connections",
    "connections",
    signal,
  );
