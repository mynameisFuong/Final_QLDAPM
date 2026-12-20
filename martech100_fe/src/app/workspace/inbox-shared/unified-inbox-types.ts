// Shared TypeScript contracts between the Unified Inbox backend read-model,
// Omnichannel dashboard, Facebook adapter, and Zalo adapter.

export type UnifiedInboxSource = "FACEBOOK" | "ZALO";

export type UnifiedThreadKey = `${UnifiedInboxSource}:${string}`;

export function toUnifiedThreadKey(
  source: UnifiedInboxSource,
  id: string,
): UnifiedThreadKey {
  return `${source}:${id}`;
}

export function parseUnifiedThreadKey(
  key: string | null | undefined,
): { source: UnifiedInboxSource; id: string } | null {
  if (!key) return null;
  const separator = key.indexOf(":");
  if (separator <= 0) return null;
  const source = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if ((source !== "FACEBOOK" && source !== "ZALO") || !id) return null;
  return { source, id };
}

export type UnifiedTag = {
  id: string;
  name: string;
  color: string;
};

export type UnifiedAccount = {
  id: string;
  source: UnifiedInboxSource;
  label: string;
  avatarUrl: string | null;
  status: string;
};

export type UnifiedConversation = {
  id: string;
  source: UnifiedInboxSource;
  threadType: "USER" | "GROUP";
  accountId: string;
  accountLabel: string;
  accountAvatarUrl: string | null;
  accountStatus: string;
  contactName: string | null;
  avatarUrl: string | null;
  lastMessage: string | null;
  lastMessagePreview: string | null;
  lastMessageIsFromSelf: boolean;
  lastMessageAt: string | null;
  needsReply: boolean;
  unreadCount: number;
  markedUnreadAt: string | null;
  pinnedAt: string | null;
  messageCount: number;
  tags: UnifiedTag[];
  messages: unknown[];
};

export type UnifiedInboxResponse = {
  conversations: UnifiedConversation[];
  accounts: UnifiedAccount[];
  tags: UnifiedTag[];
  total: number;
  totalAll: number;
  unreadTotal: number;
  unansweredTotal: number;
  hasMore: boolean;
};

export type UnifiedHubSummary = {
  messageCount: number;
  customerCount: number;
};

export type UnifiedStreamConversationEvent = {
  source: UnifiedInboxSource;
  conversationId: string | null;
  eventType?: string;
  data?: Record<string, unknown>;
};

export type UnifiedThreadMutation = Partial<
  Pick<
    UnifiedConversation,
    | "lastMessage"
    | "lastMessagePreview"
    | "lastMessageAt"
    | "lastMessageIsFromSelf"
    | "needsReply"
    | "unreadCount"
    | "markedUnreadAt"
    | "pinnedAt"
    | "messageCount"
    | "tags"
  >
>;

/**
 * Contract implemented by both `FacebookThreadAdapter` and `ZaloThreadAdapter`
 * so `/omnichannel` can render either channel into columns 2 & 3 of `InboxShell`
 * without coupling to channel-specific state or APIs.
 */
export type UnifiedThreadAdapterProps = {
  conversationId: string;
  /** Lightweight list snapshot for immediate header rendering while detail loads. */
  summary: UnifiedConversation | null;
  /** Incremented whenever SSE signals an update for this conversation. */
  refreshSignal: number;
  isImportant: boolean;
  onToggleImportant: () => void;
  isResolved: boolean;
  onToggleResolved: () => void;
  listPinnedAt?: string | null;
  onTogglePin: (pinnedAt: string | null) => Promise<{ pinnedAt: string | null } | undefined>;
  /** Mobile only: return to the conversation list column. */
  onBack: () => void;
  /** Controls the right-side detail drawer on viewports narrower than 2xl. */
  detailDrawerOpen: boolean;
  onDetailDrawerOpenChange: (open: boolean) => void;
  /** Optional className applied to the center chat column (e.g. mobile hide/show). */
  chatClassName?: string;
  /** Optional className applied to the right detail column on 2xl+. */
  detailClassName?: string;
  /** Reflects local mutations (reply sent, tag edited, read/pin) into the list. */
  onConversationMutated?: (patch: UnifiedThreadMutation) => void;
};
