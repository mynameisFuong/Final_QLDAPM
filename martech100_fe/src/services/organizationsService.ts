import { apiFetch } from "@/lib/api-client";
import type { FacebookLinkStatus } from "./settingsService";
import type { ZaloPersonalAccountList } from "./integrations";

export type OrganizationMemberRole = "ADMIN" | "MEMBER";

export type OrganizationMember = {
  userId: string;
  username: string | null;
  email: string | null;
  role: OrganizationMemberRole;
  systemRole: "admin" | "member";
  joinedAt: string;
};

export type OrganizationSummary = {
  organization: { id: string; name: string; createdAt: string; createdBy?: string };
  role: OrganizationMemberRole;
  systemRole: "admin" | "member";
  members: OrganizationMember[];
};

export type OrganizationJoinRequest = {
  requestId: string;
  userId: string;
  username: string | null;
  email: string | null;
  requestedAt: string;
};

export type MemberConnections = {
  tiktok: { id: string; displayName: string; publicUsername: string | null }[];
  facebook: FacebookLinkStatus;
  zalo: ZaloPersonalAccountList;
  youtube: { channelId: string; title: string }[];
};

export type OrganizationInviteResult = {
  inviteId: string;
  userId: string;
  username: string | null;
  status: "PENDING" | "ACCEPTED" | "REJECTED";
};

export type OrganizationInvite = {
  inviteId: string;
  orgId: string;
  orgName: string;
  invitedBy: string | null;
  createdAt: string;
};

export type MemberZaloMessage = {
  id: string;
  messageId: string;
  message: string | null;
  messageType: string | null;
  attachment: unknown;
  sentAt: string;
  undoneAt: string | null;
  from: { id: string | null; name: string | null };
  isFromSelf: boolean;
  reactions: { icon: string; senderId: string; senderName: string | null; isFromSelf: boolean }[];
};

/**
 * A nick's real connection status — distinguishes `reconnecting` (will
 * resolve on its own) and `expired` (dead token, needs a fresh QR scan)
 * from a plain `disconnected`, instead of collapsing all of it into one
 * connected/not-connected boolean.
 */
export type ZaloAccountStatus =
  | "connected"
  | "connecting"
  | "waiting_for_qr_scan"
  | "reconnecting"
  | "expired"
  | "disconnected"
  | "error";

export type MemberZaloConversation = {
  conversationId: string;
  threadId: string;
  threadType: "USER" | "GROUP";
  name: string | null;
  avatarUrl: string | null;
  avatarFallbackUrl?: string | null;
  groupMetadata?: {
    groupId: string;
    name: string | null;
    avatarUrl: string | null;
    avatarFallbackUrl: string | null;
    memberCount: number | null;
    syncedAt: string | null;
    status: string;
  } | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  needsReply: boolean;
  unreadCount: number;
  markedUnreadAt?: string | null;
  pinnedAt: string | null;
  messageCount: number;
  account: { accountId: string; name: string | null; avatarUrl: string | null; status: ZaloAccountStatus };
  tags: { id: string; name: string; color: string }[];
  messages: MemberZaloMessage[];
};

/** Every organization the current user belongs to — a user may belong to several. */
export function listMyOrganizations() {
  return apiFetch<OrganizationSummary[]>("organizations/me");
}

export function createOrganization(name: string) {
  return apiFetch<OrganizationSummary>("organizations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function requestToJoinOrganization(orgId: string) {
  return apiFetch<{ id: string; status: string }>(
    "organizations/join-requests",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId }),
    },
  );
}

/** Invites a user by username — they get a notification and must accept before joining. */
export function inviteOrganizationMember(orgId: string, username: string) {
  return apiFetch<OrganizationInviteResult>(
    `organizations/${encodeURIComponent(orgId)}/members`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    },
  );
}

export function listMyOrganizationInvites() {
  return apiFetch<OrganizationInvite[]>("organizations/invites/me");
}

export function respondToOrganizationInvite(inviteId: string, accept: boolean) {
  return apiFetch<{ inviteId: string; status: string }>(
    `organizations/invites/${encodeURIComponent(inviteId)}/respond`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    },
  );
}

export function updateOrganizationMemberRole(
  orgId: string,
  userId: string,
  role: OrganizationMemberRole,
) {
  return apiFetch<OrganizationSummary>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    },
  );
}

export function removeOrganizationMember(orgId: string, userId: string) {
  return apiFetch<OrganizationSummary>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}

export function getMemberConnections(orgId: string, userId: string) {
  return apiFetch<MemberConnections>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/connections`,
  );
}

export function listMemberZaloConversations(orgId: string, userId: string, signal?: AbortSignal) {
  return apiFetch<{ conversations: MemberZaloConversation[] }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/conversations`,
    { signal },
  );
}

export function getMemberZaloConversation(
  orgId: string,
  userId: string,
  conversationId: string,
  signal?: AbortSignal,
) {
  return apiFetch<MemberZaloConversation>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/conversations/${encodeURIComponent(conversationId)}`,
    { signal },
  );
}

export function getMemberZaloOlderMessages(
  orgId: string,
  userId: string,
  conversationId: string,
  before: string,
  limit?: number,
) {
  const params = new URLSearchParams({ before });
  if (limit) params.set("limit", String(limit));
  return apiFetch<{ messages: MemberZaloMessage[]; hasMore: boolean }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
  );
}

/** Org admin sends a reply as one of `userId`'s own Zalo nicks. */
export function sendMemberZaloMessage(
  orgId: string,
  userId: string,
  payload: { accountId: string; threadId: string; message?: string; file?: File },
) {
  const init: RequestInit = payload.file
    ? (() => {
        const form = new FormData();
        form.set("accountId", payload.accountId);
        form.set("threadId", payload.threadId);
        if (payload.message) form.set("message", payload.message);
        form.set("file", payload.file!);
        return { method: "POST", body: form };
      })()
    : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: payload.accountId,
          threadId: payload.threadId,
          message: payload.message,
        }),
      };

  return apiFetch<{ sent: true; messageId: string | null }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/messages`,
    init,
  );
}

/** Org admin reads the tag catalogue for one of a member's nicks. */
export function listMemberZaloTags(orgId: string, userId: string, accountId?: string, signal?: AbortSignal) {
  return apiFetch<{ id: string; name: string; color: string }[]>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/tags${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ""}`,
    { signal },
  );
}

/** Org admin replaces the tag set on one of a member's conversations. */
export function setMemberConversationTags(
  orgId: string,
  userId: string,
  conversationId: string,
  tagIds: string[],
) {
  return apiFetch<MemberZaloConversation>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/conversations/${encodeURIComponent(conversationId)}/tags`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: tagIds }),
    },
  );
}

/** Org admin creates a tag on one of a member's nicks. */
export function createMemberZaloTag(
  orgId: string,
  userId: string,
  payload: { accountId: string; name: string },
) {
  return apiFetch<{ id: string; name: string; color: string }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/tags`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

/** Org admin edits a tag belonging to one of a member's nicks. */
export function updateMemberZaloTag(
  orgId: string,
  userId: string,
  tagId: string,
  payload: { name?: string; color?: string },
) {
  return apiFetch<{ id: string; name: string; color: string }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/tags/${encodeURIComponent(tagId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

/** Org admin deletes a tag belonging to one of a member's nicks. */
export function deleteMemberZaloTag(orgId: string, userId: string, tagId: string) {
  return apiFetch<{ id: string; deleted: true }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/tags/${encodeURIComponent(tagId)}`,
    { method: "DELETE" },
  );
}

/** Org admin pins/unpins one of a member's conversations. */
export function setMemberConversationPinned(
  orgId: string,
  userId: string,
  conversationId: string,
  pinned: boolean,
) {
  return apiFetch<{ conversationId: string; pinnedAt: string | null }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/conversations/${encodeURIComponent(conversationId)}/pin`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    },
  );
}

/** Org admin recalls a message sent from one of a member's nicks. */
export function undoMemberZaloMessage(orgId: string, userId: string, messageId: string) {
  return apiFetch<{ undoneAt: string }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/messages/${encodeURIComponent(messageId)}/undo`,
    { method: "POST" },
  );
}

/** Org admin reacts to a message in one of a member's conversations. */
export function reactToMemberZaloMessage(
  orgId: string,
  userId: string,
  messageId: string,
  icon: string,
) {
  return apiFetch<{ icon: string }>(
    `organizations/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/zalo/messages/${encodeURIComponent(messageId)}/reaction`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ icon }),
    },
  );
}

export type ZaloDashboardAccount = {
  accountId: string;
  name: string | null;
  avatarUrl: string | null;
  status: string;
  lastSyncedAt: string | null;
  owner: { userId: string; username: string | null; email: string | null } | null;
  conversationCount: number;
  individualCount: number;
  groupCount: number;
  messageCount: number;
};

export type ZaloDashboardContact = {
  conversationId: string;
  accountId: string;
  name: string | null;
  avatarUrl: string | null;
  threadType: "USER" | "GROUP";
  lastMessageAt: string | null;
  messageCount: number;
};

export type ZaloDashboardTag = {
  id: string;
  /** Tags are scoped per user, shared across every nick they own. */
  ownerId: string;
  ownerUsername: string | null;
  name: string;
  color: string;
  conversationCount: number;
};

export type ZaloDashboard = {
  accounts: ZaloDashboardAccount[];
  totals: {
    accountCount: number;
    individualCount: number;
    groupCount: number;
    messageCount: number;
  };
  topSenders: ZaloDashboardAccount[];
  topContacts: ZaloDashboardContact[];
  tags: ZaloDashboardTag[];
};

export type ZaloDashboardFilters = {
  tagId?: string;
  /** ISO-8601; narrows every metric to messages sent on/after this date. */
  dateFrom?: string;
  /** ISO-8601; narrows every metric to messages sent on/before this date. */
  dateTo?: string;
};

/** Org-wide Zalo dashboard — every member's nicks, rolled up. Admin-only. */
export function getZaloDashboard(orgId: string, filters?: ZaloDashboardFilters) {
  const params = new URLSearchParams();
  if (filters?.tagId) params.set("tagId", filters.tagId);
  if (filters?.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) params.set("dateTo", filters.dateTo);
  const search = params.size > 0 ? `?${params.toString()}` : "";
  return apiFetch<ZaloDashboard>(
    `organizations/${encodeURIComponent(orgId)}/zalo/dashboard${search}`,
  );
}

export type ZaloDashboardDailyPoint = {
  date: string;
  messageCount: number;
  bulkMessageCount: number;
};

/** Daily message-count timeline for the dashboard's line chart. Admin-only. */
export function getZaloDashboardDaily(
  orgId: string,
  filters: {
    tagId?: string;
    accountIds?: string[];
    ownerUserIds?: string[];
    dateFrom: string;
    dateTo: string;
  },
) {
  const params = new URLSearchParams({
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });
  if (filters.tagId) params.set("tagId", filters.tagId);
  for (const accountId of filters.accountIds ?? []) params.append("accountIds", accountId);
  for (const userId of filters.ownerUserIds ?? []) params.append("ownerUserIds", userId);
  return apiFetch<{ daily: ZaloDashboardDailyPoint[] }>(
    `organizations/${encodeURIComponent(orgId)}/zalo/dashboard/daily?${params.toString()}`,
  );
}

export type ZaloBulkDashboard = {
  campaigns: {
    total: number;
    running: number;
    paused: number;
    completed: number;
    cancelled: number;
    draft: number;
  };
  recipients: { total: number; success: number; failed: number; pending: number };
  messages: {
    total: number;
    sent: number;
    failed: number;
    pending: number;
    skipped: number;
    unknown: number;
  };
};

/** Bulk-sending stats (campaigns, customers, messages) for the dashboard's "Gửi hàng loạt" section. */
export function getZaloBulkDashboard(
  orgId: string,
  filters?: {
    accountIds?: string[];
    ownerUserIds?: string[];
    dateFrom?: string;
    dateTo?: string;
  },
) {
  const params = new URLSearchParams();
  for (const accountId of filters?.accountIds ?? []) params.append("accountIds", accountId);
  for (const userId of filters?.ownerUserIds ?? []) params.append("ownerUserIds", userId);
  if (filters?.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) params.set("dateTo", filters.dateTo);
  const search = params.size > 0 ? `?${params.toString()}` : "";
  return apiFetch<ZaloBulkDashboard>(
    `organizations/${encodeURIComponent(orgId)}/zalo/dashboard/bulk${search}`,
  );
}

export function listOrganizationJoinRequests(orgId: string) {
  return apiFetch<OrganizationJoinRequest[]>(
    `organizations/${encodeURIComponent(orgId)}/join-requests`,
  );
}

export function reviewOrganizationJoinRequest(
  orgId: string,
  requestId: string,
  approve: boolean,
) {
  return apiFetch<{ requestId: string; status: string }>(
    `organizations/${encodeURIComponent(orgId)}/join-requests/${encodeURIComponent(requestId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approve }),
    },
  );
}
