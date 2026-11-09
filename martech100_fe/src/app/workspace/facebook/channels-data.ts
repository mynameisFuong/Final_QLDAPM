import type { FacebookPage } from "./types";
import { apiFetch, ApiError } from "@/lib/api-client";

type BackendInsightPage = {
  pageId: string;
  pageName: string;
  category: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  isLinked: boolean;
  lastSyncedAt: string | null;
  followersCount: number | null;
  reach28d?: number;
  impressions28d?: number;
  engagements28d?: number;
  reactions28d?: number;
  comments28d?: number;
  shares28d?: number;
};

export type PostsSummary = {
  total: number;
  today: number;
  last7Days: number;
};

type PostsSummaryResponse = Partial<PostsSummary> & {
  error?: string;
};

/**
 * The Fanpage directory's source of truth is our own database, not a live
 * Facebook Graph API call: every Page Facebook returned the last time
 * someone connected or reconnected their account is already stored (see
 * `FbTokenService.syncManagedPages`), both linked and not-yet-linked. Once a
 * Page is in that table there's no reason to hit Graph API on every page
 * load just to re-list it — this reads it from `/insights/pages` instead.
 */
export async function fetchAllFacebookPages(signal?: AbortSignal): Promise<FacebookPage[]> {
  let pages: BackendInsightPage[];
  try {
    pages = await apiFetch<BackendInsightPage[]>("insights/pages", { signal });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }

  return pages
    .filter((page) => page.isActive)
    .map((page) => ({
      id: page.pageId,
      name: page.pageName,
      category: page.category ?? undefined,
      pictureUrl: page.avatarUrl ?? undefined,
      followersCount: page.followersCount ?? undefined,
      isLinked: page.isLinked,
      lastSyncedAt: page.lastSyncedAt,
      reach28d: page.reach28d ?? 0,
      impressions28d: page.impressions28d ?? 0,
      engagements28d: page.engagements28d ?? 0,
      reactions28d: page.reactions28d ?? 0,
      comments28d: page.comments28d ?? 0,
      shares28d: page.shares28d ?? 0,
    }));
}

/**
 * Re-syncs every managed Page from the live Facebook Graph API into the
 * database — the one deliberate exception to "never call Graph API from the
 * Fanpage directory", triggered only by the user's own "Tải lại dữ liệu"
 * click, never on a normal page load.
 */
export async function resyncFacebookPages(signal?: AbortSignal): Promise<void> {
  try {
    await apiFetch("facebook/token/refresh", { method: "PUT", body: JSON.stringify({}), signal });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }
}

export async function fetchPostsSummary(signal?: AbortSignal): Promise<PostsSummary> {
  let json: PostsSummaryResponse;
  try {
    json = await apiFetch<PostsSummaryResponse>("insights/pages/posts-summary", { signal });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }
  return {
    total: json.total ?? 0,
    today: json.today ?? 0,
    last7Days: json.last7Days ?? 0,
  };
}
