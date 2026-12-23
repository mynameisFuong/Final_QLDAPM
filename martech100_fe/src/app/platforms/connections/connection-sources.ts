import { apiFetch } from "@/lib/api-client";
import {
  getZaloOAuthConnection,
  listZaloPersonalAccounts,
  type ZaloOAuthConnection,
  type ZaloPersonalAccount,
} from "@/services/integrations";
import type { AvailablePage } from "@/services/pageAccessService";

export const platforms = ["zalo", "facebook", "tiktok", "youtube"] as const;
export type Platform = (typeof platforms)[number];
export type Status =
  | "connected"
  | "reconnecting"
  | "needsReconnect"
  | "checking"
  | "unknown"
  | "expired"
  | "noAccess"
  | "publicTracking";

export const platformInfo = {
  zalo: { name: "Zalo" },
  facebook: { name: "Facebook" },
  tiktok: { name: "TikTok" },
  youtube: { name: "YouTube" },
} satisfies Record<Platform, { name: string }>;

export type Connection = {
  ownerId?: string;
  ownerName?: string;
  id: string;
  name?: string;
  kind:
    | "zaloPersonal"
    | "zaloOAuth"
    | "facebookPage"
    | "tiktokAccount"
    | "youtubeChannel";
  status: Status;
};

export const needsAttention = (status: Status) =>
  status === "needsReconnect" || status === "expired" || status === "unknown";

export function connectionUrl(
  platform: Platform | "all",
  manage?: Platform,
): string {
  return `/platforms/connections?platform=${platform}${manage ? `&manage=${manage}` : ""}`;
}

export type TikTokAccountItem = {
  openId: string;
  displayName: string;
  connectionType: "OAUTH" | "PUBLIC_CRAWL";
  refreshExpiresAt?: string;
};

export type YouTubeChannelItem = {
  id: string;
  title: string;
  managementStatus?: "CONNECTED" | "PUBLIC_ONLY";
};

type YouTubeChannelsPage = {
  channels: YouTubeChannelItem[];
  hasMore: boolean;
};

export function mapZaloPersonalAccount(account: ZaloPersonalAccount): Connection {
  let status: Status;
  if (account.statusCheckError) {
    status = "unknown";
  } else if (account.connected) {
    status = "connected";
  } else if (account.status === "reconnecting") {
    status = "reconnecting";
  } else if (
    account.status === "waiting_for_qr_scan" ||
    account.status === "connecting"
  ) {
    status = "checking";
  } else if (account.status === "expired") {
    status = "expired";
  } else {
    status = "needsReconnect";
  }

  return {
    id: account.accountId,
    name: account.displayName,
    ownerId: account.ownerId,
    ownerName: account.ownerName,
    kind: "zaloPersonal",
    status,
  };
}

export function mapZaloOAuthConnection(
  account: ZaloOAuthConnection,
): Connection | null {
  if (!account.connected && !account.zaloUserId) return null;
  return {
    id: account.zaloUserId ?? "oauth",
    name: account.zaloName,
    kind: "zaloOAuth",
    status: account.connected ? "connected" : "needsReconnect",
  };
}

export function mapFacebookPage(page: AvailablePage): Connection {
  const status: Status =
    page.credentialStatus === "UNAVAILABLE"
      ? "needsReconnect"
      : page.permissionStatus === "APPROVED"
        ? "connected"
        : "noAccess";

  return {
    id: page.internalPageId,
    name: page.name,
    kind: "facebookPage",
    status,
  };
}

export function mapTikTokAccount(
  account: TikTokAccountItem,
  now = Date.now(),
): Connection {
  const status: Status =
    account.connectionType === "PUBLIC_CRAWL"
      ? "publicTracking"
      : account.refreshExpiresAt &&
          Date.parse(account.refreshExpiresAt) <= now
        ? "expired"
        : "connected";

  return {
    id: account.openId,
    name: account.displayName,
    kind: "tiktokAccount",
    status,
  };
}

export function mapYouTubeChannel(channel: YouTubeChannelItem): Connection {
  return {
    id: channel.id,
    name: channel.title,
    kind: "youtubeChannel",
    status:
      channel.managementStatus === "CONNECTED"
        ? "connected"
        : "publicTracking",
  };
}

export function dedupeRows<T extends { key: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    unique.push(row);
  }
  return unique;
}

export function partitionRows<T extends { status: Status }>(rows: T[]): {
  attention: T[];
  remaining: T[];
} {
  const attention: T[] = [];
  const remaining: T[] = [];
  for (const row of rows) {
    if (needsAttention(row.status)) {
      attention.push(row);
    } else {
      remaining.push(row);
    }
  }
  return { attention, remaining };
}

export const sources: {
  id: string;
  platform: Platform;
  load: (signal: AbortSignal, orgId?: string) => Promise<Connection[]>;
}[] = [
  {
    id: "zalo-personal",
    platform: "zalo",
    async load(signal, orgId) {
      const { accounts } = await listZaloPersonalAccounts(signal, orgId);
      return accounts.map(mapZaloPersonalAccount);
    },
  },
  {
    id: "zalo-oauth",
    platform: "zalo",
    async load(signal) {
      const account = await getZaloOAuthConnection(signal);
      const mapped = mapZaloOAuthConnection(account);
      return mapped ? [mapped] : [];
    },
  },
  {
    id: "facebook",
    platform: "facebook",
    async load(signal) {
      const pages = await apiFetch<AvailablePage[]>(
        "facebook/available-pages",
        { signal },
      );
      return pages.map(mapFacebookPage);
    },
  },
  {
    id: "tiktok",
    platform: "tiktok",
    async load(signal) {
      const { accounts } = await apiFetch<{ accounts: TikTokAccountItem[] }>(
        "tiktok/accounts",
        { signal },
      );
      return accounts.map((account) => mapTikTokAccount(account));
    },
  },
  {
    id: "youtube",
    platform: "youtube",
    async load(signal) {
      const seen = new Set<string>();
      const channels: Connection[] = [];
      for (let page = 1; ; page++) {
        const result = await apiFetch<YouTubeChannelsPage>(
          `youtube/channels?page=${page}`,
          { signal },
        );
        for (const channel of result.channels) {
          if (seen.has(channel.id)) continue;
          seen.add(channel.id);
          channels.push(mapYouTubeChannel(channel));
        }
        if (!result.hasMore || result.channels.length === 0) return channels;
      }
    },
  },
];

export type PaginatedResult<T> = {
  items: T[];
  currentPage: number;
  totalPages: number;
  start: number;
  end: number;
  total: number;
};

export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const startIndex = (currentPage - 1) * safeSize;
  const endIndex = startIndex + safeSize;
  return {
    items: rows.slice(startIndex, endIndex),
    currentPage,
    totalPages,
    start: total === 0 ? 0 : startIndex + 1,
    end: Math.min(total, endIndex),
    total,
  };
}

export function getPageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);
  if (windowStart > 2) pages.push("ellipsis");
  for (let page = windowStart; page <= windowEnd; page++) {
    pages.push(page);
  }
  if (windowEnd < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}
