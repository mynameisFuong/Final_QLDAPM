export type ZaloToolAccount = {
  accountId: string;
  connected: boolean;
  displayName?: string | null;
  avatarUrl?: string | null;
};

export type ZaloToolConversation = {
  conversationId: string;
  threadId: string;
  threadType: "USER" | "GROUP";
  name: string | null;
  alias?: string | null;
  displayName?: string | null;
  profileName?: string | null;
  avatarUrl: string | null;
  account: {
    accountId: string;
    name: string | null;
    connected: boolean;
  };
};

export type ZaloFriendshipStatus =
  | "FRIEND"
  | "INCOMING_REQUEST"
  | "OUTGOING_REQUEST"
  | "NONE"
  | "UNKNOWN";

export type ZaloDirectContact = {
  accountId: string;
  userId: string;
  displayName: string | null;
  avatar: string | null;
  phone: string | null;
  friendshipStatus: ZaloFriendshipStatus;
};

/**
 * Public inbox routes verified in the current backend contract. Keep missing
 * mutations disabled instead of presenting controls that can only fake a
 * successful Zalo operation.
 */
export const ZALO_CONTACT_API_SUPPORT = {
  conversationProfile: true,
  findPeople: true,
  listContacts: false,
  sendFriendRequest: true,
  createGroup: true,
} as const;

/** `t` is the `workspaceZalo.contactToolsState` translator from the caller. */
type ContactToolsStateT = (key: string) => string;

export function friendshipStatusLabel(
  status: ZaloFriendshipStatus,
  t: ContactToolsStateT,
): string {
  switch (status) {
    case "FRIEND":
      return t("statusFriend");
    case "INCOMING_REQUEST":
      return t("statusIncomingRequest");
    case "OUTGOING_REQUEST":
      return t("statusOutgoingRequest");
    case "NONE":
      return t("statusNone");
    default:
      return t("statusUnknown");
  }
}

export function canSendZaloFriendRequest(status: ZaloFriendshipStatus): boolean {
  return status === "NONE" || status === "INCOMING_REQUEST";
}

export function getZaloContactErrorMessage(
  error: unknown,
  action: "search" | "profile" | "friend",
  t: ContactToolsStateT,
): string {
  const failure = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = typeof failure?.status === "number" ? failure.status : null;
  const code = typeof failure?.code === "string" ? failure.code : null;

  if (status === 400 || code === "INVALID_VIETNAMESE_PHONE") {
    return action === "friend"
      ? t("friendInvalidGreeting")
      : t("invalidVietnamesePhone");
  }
  if (status === 401) return t("sessionExpired");
  if (status === 404 || code === "ZALO_USER_NOT_FOUND" || code === "ZALO_PROFILE_NOT_FOUND") {
    return action === "profile"
      ? t("profileNotFound")
      : t("userNotFoundByPhone");
  }
  if (status === 409 || code === "ZALO_ALREADY_FRIENDS") {
    return t("alreadyFriends");
  }
  if (status === 429) return t("tooFast");
  if (status === 502) return t("zaloRejectedOrUnavailable");
  if (status === 503 || code === "ZALO_ACCOUNT_OFFLINE") {
    return t("accountOffline");
  }
  if (typeof failure?.message === "string" && failure.message.trim()) return failure.message;
  return action === "search"
    ? t("searchFallbackError")
    : action === "profile"
      ? t("profileFallbackError")
      : t("friendFallbackError");
}

export function zaloToolConversationName(
  conversation: ZaloToolConversation,
  t: ContactToolsStateT,
): string {
  return (
    conversation.alias?.trim() ||
    conversation.displayName?.trim() ||
    conversation.profileName?.trim() ||
    conversation.name?.trim() ||
    t("zaloUserFallback")
  );
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("vi")
    .trim();
}

/** Contacts are existing 1-1 threads, strictly scoped to one personal nick. */
export function filterSyncedZaloContacts(
  conversations: ZaloToolConversation[],
  accountId: string,
  t: ContactToolsStateT,
  query = "",
): ZaloToolConversation[] {
  const needle = normalizeSearch(query);
  const unique = new Map<string, ZaloToolConversation>();

  for (const conversation of conversations) {
    if (conversation.threadType !== "USER" || conversation.account.accountId !== accountId) continue;
    const key = `${conversation.account.accountId}:${conversation.threadId}`;
    if (!unique.has(key)) unique.set(key, conversation);
  }

  return Array.from(unique.values())
    .filter((conversation) => {
      if (!needle) return true;
      return (
        normalizeSearch(zaloToolConversationName(conversation, t)).includes(needle) ||
        normalizeSearch(conversation.threadId).includes(needle)
      );
    })
    .sort((left, right) =>
      zaloToolConversationName(left, t).localeCompare(zaloToolConversationName(right, t), "vi"),
    );
}

export function validateZaloGroupDraft(
  input: {
    account: ZaloToolAccount | null;
    memberIds: string[];
    groupName: string;
  },
  t: ContactToolsStateT,
): string[] {
  const errors: string[] = [];
  if (!input.account) errors.push(t("chooseZaloAccount"));
  else if (!input.account.connected) errors.push(t("accountDisconnected"));

  if (new Set(input.memberIds).size === 0) {
    errors.push(t("chooseAtLeastOneMember"));
  }
  if (!input.groupName.trim()) errors.push("Vui lòng đặt tên nhóm.");
  if (input.memberIds.length > 50) errors.push("Chỉ chọn tối đa 50 thành viên mỗi lần.");
  if (input.memberIds.some(id => !/^[1-9]\d{0,31}$/.test(id))) errors.push("UID thành viên không hợp lệ.");
  if (input.groupName.trim().length > 100) {
    errors.push(t("groupNameTooLong"));
  }
  return errors;
}
