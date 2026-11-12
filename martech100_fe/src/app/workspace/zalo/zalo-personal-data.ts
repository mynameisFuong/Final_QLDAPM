import type { ZaloPersonalStatus } from "@/services/integrations";

export type { ZaloPersonalStatus } from "@/services/integrations";

export type ZaloDirectoryAccount = {
  accountId: string;
  /**
   * Full connection status, not a collapsed boolean — a nick mid-relogin
   * (`reconnecting`) can still send once it lands, so callers that gate
   * sending on this should treat that the same as `connected` rather than
   * refusing outright the way a flat `connected: boolean` would.
   */
  status: ZaloPersonalStatus;
  displayName: string | null;
  avatarUrl: string | null;
  lastSyncedAt: string | null;
};

/** True when a send/start-conversation attempt is worth making right now. */
export function canAttemptSend(status: ZaloPersonalStatus): boolean {
  return status === "connected" || status === "reconnecting";
}

export type ZaloDirectoryTag = {
  id: string;
  name: string;
  color: string;
};

export type ZaloFriendProfile = {
  id: string;
  accountId: string;
  userId: string;
  conversationId: string | null;
  displayName: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  phone: string | null;
  gender: number | string | null;
  dateOfBirth: number | string | null;
  statusText: string | null;
  isFriend: boolean | null;
  isBlocked: boolean | null;
  dataStatus: string | null;
  syncedAt: string | null;
  accountName: string;
  tags: ZaloDirectoryTag[];
};

export type ZaloFriendDirectory = {
  friends: ZaloFriendProfile[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  lastSyncedAt: string | null;
  syncStatus: string | null;
  syncError: string | null;
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordAt(value: UnknownRecord, key: string): UnknownRecord | null {
  return isRecord(value[key]) ? value[key] : null;
}

function textAt(value: UnknownRecord, ...keys: string[]): string | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return null;
}

function numberAt(value: UnknownRecord, ...keys: string[]): number | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    if (typeof candidate === "string" && candidate.trim() && Number.isFinite(Number(candidate))) {
      return Number(candidate);
    }
  }
  return null;
}

function booleanAt(value: UnknownRecord, ...keys: string[]): boolean | null {
  for (const key of keys) {
    if (typeof value[key] === "boolean") return value[key];
  }
  return null;
}

function tagsAt(value: UnknownRecord): ZaloDirectoryTag[] {
  const tags = Array.isArray(value.tags) ? value.tags : [];
  return tags.flatMap((tag) => {
    if (!isRecord(tag)) return [];
    const id = textAt(tag, "id", "tagId");
    const name = textAt(tag, "name");
    if (!id || !name) return [];
    return [{ id, name, color: textAt(tag, "color") ?? "#64748B" }];
  });
}

export function normalizeZaloFriend(value: unknown): ZaloFriendProfile | null {
  if (!isRecord(value)) return null;
  const account = recordAt(value, "account");
  const profile = recordAt(value, "profile");
  const accountId = textAt(value, "accountId") ?? (account ? textAt(account, "accountId", "id") : null);
  const userId = textAt(value, "userId", "zaloUserId", "externalUserId", "contactUserId");
  if (!accountId || !userId) return null;
  const source = (Array.isArray(value.sources) ? value.sources : []).find(
    (item): item is UnknownRecord =>
      isRecord(item) && textAt(item, "accountId") === accountId,
  );

  const displayName =
    textAt(value, "displayName", "zaloName", "name", "alias") ?? "Người dùng Zalo";
  const id = textAt(value, "id", "friendId") ?? `${accountId}:${userId}`;
  const rawGender = value.gender ?? profile?.gender;
  const rawBirth =
    value.dateOfBirthText ??
    profile?.dateOfBirthText ??
    value.dateOfBirth ??
    profile?.dateOfBirth ??
    value.birthday;

  return {
    id,
    accountId,
    userId,
    conversationId: textAt(value, "conversationId"),
    displayName,
    avatarUrl:
      textAt(value, "avatarUrl", "avatar") ??
      (profile ? textAt(profile, "avatarUrl", "avatar") : null),
    coverUrl:
      textAt(value, "coverUrl", "cover") ??
      (profile ? textAt(profile, "coverUrl", "cover") : null),
    phone:
      textAt(value, "phone", "phoneNumber") ??
      (profile ? textAt(profile, "phone", "phoneNumber") : null),
    gender: typeof rawGender === "string" || typeof rawGender === "number" ? rawGender : null,
    dateOfBirth: typeof rawBirth === "string" || typeof rawBirth === "number" ? rawBirth : null,
    statusText:
      textAt(value, "statusText", "bio", "statusMessage") ??
      (profile ? textAt(profile, "statusText", "status", "bio") : null),
    isFriend:
      booleanAt(value, "isFriend") ??
      (profile ? booleanAt(profile, "isFriend") : null),
    isBlocked:
      booleanAt(value, "isBlocked") ??
      (profile ? booleanAt(profile, "isBlocked") : null),
    dataStatus: textAt(value, "dataStatus", "syncStatus"),
    syncedAt: textAt(value, "syncedAt", "lastSyncedAt", "updatedAt"),
    accountName:
      textAt(value, "accountName", "sourceAccountName") ??
      (source ? textAt(source, "accountName") : null) ??
      (account ? textAt(account, "displayName", "name") : null) ??
      "Tài khoản Zalo",
    tags: source ? tagsAt(source) : tagsAt(value),
  };
}

export function normalizeFriendDirectory(response: unknown): ZaloFriendDirectory {
  const root = isRecord(response) ? response : {};
  const payload = isRecord(root.data) ? root.data : root;
  const pagination = recordAt(payload, "pagination") ?? recordAt(payload, "meta") ?? {};
  const sync = recordAt(payload, "sync") ?? recordAt(payload, "syncStatus") ?? {};
  const rawFriends =
    (Array.isArray(payload.friends) && payload.friends) ||
    (Array.isArray(payload.items) && payload.items) ||
    (Array.isArray(root.data) && root.data) ||
    [];
  const friends = rawFriends.flatMap((friend) => {
    const normalized = normalizeZaloFriend(friend);
    return normalized ? [normalized] : [];
  });
  const page = numberAt(pagination, "page", "currentPage") ?? numberAt(payload, "page") ?? 1;
  const limit = numberAt(pagination, "limit", "pageSize") ?? numberAt(payload, "limit") ?? 20;
  const total = numberAt(pagination, "total", "totalItems") ?? numberAt(payload, "total") ?? friends.length;
  const totalPages =
    numberAt(pagination, "totalPages", "pages") ??
    numberAt(payload, "totalPages") ??
    Math.max(1, Math.ceil(total / Math.max(1, limit)));

  return {
    friends,
    page,
    limit,
    total,
    totalPages,
    lastSyncedAt:
      textAt(sync, "lastSyncedAt", "completedAt") ?? textAt(payload, "lastSyncedAt"),
    syncStatus: textAt(sync, "status") ?? textAt(payload, "syncStatus"),
    syncError:
      textAt(sync, "error", "lastError", "message") ?? textAt(payload, "syncError", "lastSyncError"),
  };
}

export function mergeZaloProfile(
  friend: ZaloFriendProfile,
  response: unknown,
): ZaloFriendProfile {
  const root = isRecord(response) ? response : {};
  const payload = isRecord(root.data) ? root.data : root;
  return {
    ...friend,
    userId: textAt(payload, "userId", "zaloUserId") ?? friend.userId,
    displayName:
      textAt(payload, "displayName", "zaloName", "name", "alias") ?? friend.displayName,
    avatarUrl: textAt(payload, "avatarUrl", "avatar") ?? friend.avatarUrl,
    coverUrl: textAt(payload, "coverUrl", "cover") ?? friend.coverUrl,
    phone: textAt(payload, "phone", "phoneNumber") ?? friend.phone,
    gender:
      typeof payload.gender === "string" || typeof payload.gender === "number"
        ? payload.gender
        : friend.gender,
    dateOfBirth:
      textAt(payload, "dateOfBirthText") ??
      (typeof payload.dateOfBirth === "string" || typeof payload.dateOfBirth === "number"
        ? payload.dateOfBirth
        : friend.dateOfBirth),
    statusText: textAt(payload, "statusText", "status", "bio") ?? friend.statusText,
    isFriend: booleanAt(payload, "isFriend") ?? friend.isFriend,
    isBlocked: booleanAt(payload, "isBlocked") ?? friend.isBlocked,
  };
}

export function formatZaloTimestamp(value: string | null): string {
  if (!value) return "Chưa đồng bộ";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Không rõ thời gian";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}
