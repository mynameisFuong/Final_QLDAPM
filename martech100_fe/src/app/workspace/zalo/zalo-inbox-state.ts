/** The backend's persisted id is stable across history, polling and SSE refreshes. */
export function mergeZaloMessagePages<T extends { id: string; sentAt: string }>(previous: T[], incoming: T[]): T[] {
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt));
}

export function shouldSubmitZaloKey(key: string, shift: boolean, composing: boolean, repeat: boolean) {
  return key === "Enter" && !shift && !composing && !repeat;
}

export function isConfirmedZaloAction(result: unknown, kind: "reply" | "reaction" | "sticker", icon = ""): boolean {
  if (!result || typeof result !== "object") return false;
  const value = result as Record<string, unknown>;
  return kind === "reaction"
    ? value.icon === icon
    : value.sent === true && typeof value.messageId === "string" && Boolean(value.messageId);
}

/** HTTP success alone does not confirm that Zalo accepted a send. */
export function assertConfirmedZaloSend(result: unknown): void {
  const value = result && typeof result === "object" ? result as Record<string, unknown> : null;
  if (value?.sent === true && typeof value.messageId === "string" && value.messageId.trim() &&
      (value.status === undefined || value.status === "SENT")) return;
  if (value?.status === "FAILED") {
    throw new Error(value.errorCode === "ZALO_ACCOUNT_OFFLINE"
      ? "Nick Zalo đang mất kết nối. Tin nhắn chưa được gửi."
      : "Gửi tin nhắn thất bại. Zalo chưa xác nhận tin nhắn.");
  }
  throw new Error("Chưa xác nhận tin nhắn đã gửi. Không tự gửi lại để tránh trùng tin.");
}

export function safeMediaUrl(value?: string | null): string | null {
  if (!value) return null;
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : null; }
  catch { return null; }
}

export type ZaloInboxAvailability = {
  isViewingOthers: boolean;
  inboxUnavailable: boolean;
  accountsLoading: boolean;
  accountsError: string | null;
  conversationsLoading: boolean;
  conversationsError: string | null;
  accountCount: number;
  conversationCount: number;
};

/** A selected member belongs to one specific conversation and source account. */
export function isCurrentGroupSender(
  target: { conversationId: string; sourceAccountId: string; groupId: string } | null,
  conversation: { conversationId: string; threadId: string; threadType: "USER" | "GROUP"; account: { accountId: string } } | null,
): boolean {
  return Boolean(target && conversation?.threadType === "GROUP" &&
    target.conversationId === conversation.conversationId &&
    target.sourceAccountId === conversation.account.accountId &&
    target.groupId === conversation.threadId);
}

export function isMatchingSenderProfile(
  target: { userId: string; sourceAccountId: string },
  profile: { userId: string; sourceAccountId?: string },
): boolean {
  return profile.userId === target.userId &&
    (!profile.sourceAccountId || profile.sourceAccountId === target.sourceAccountId);
}

/**
 * The connect-account takeover is intentionally strict. An empty array is
 * meaningful only after both independent requests have completed
 * successfully; otherwise it may merely be the initial value of local state.
 */
export function shouldShowNoZaloAccount({
  isViewingOthers,
  inboxUnavailable,
  accountsLoading,
  accountsError,
  conversationsLoading,
  conversationsError,
  accountCount,
  conversationCount,
}: ZaloInboxAvailability): boolean {
  return (
    !isViewingOthers &&
    !inboxUnavailable &&
    !accountsLoading &&
    accountsError === null &&
    !conversationsLoading &&
    conversationsError === null &&
    accountCount === 0 &&
    conversationCount === 0
  );
}

