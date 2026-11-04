import "server-only";
import { backendFetch } from "./backend-api";
import { decodeRouteParam } from "./route-params";

export type TikTokAccount = {
  openId: string; unionId?: string; displayName: string; avatarUrl?: string;
  connectionType: "OAUTH" | "PUBLIC_CRAWL"; publicUsername?: string;
  publicChannelUrl?: string; scopes: string[]; accessExpiresAt?: string;
  refreshExpiresAt?: string; followerCount?: number; followingCount?: number;
  likesCount?: number; videoCount?: number;
  connectedAt: string; updatedAt: string; lastSyncedAt?: string | null;
  lastSyncStatus?: string; lastSyncError?: string | null;
};
export type AccountsResponse = {
  accounts: TikTokAccount[];
  configured: boolean;
  publicCrawl?: { enabled: boolean; source: string; maxVideos: number };
};
export async function listTikTokAccounts() {
  return (await backendFetch<AccountsResponse>("tiktok/accounts")).accounts;
}
export function getTikTokAccount(openId: string) {
  return backendFetch<TikTokAccount>(
    `tiktok/accounts/${encodeURIComponent(decodeRouteParam(openId))}`,
  );
}
