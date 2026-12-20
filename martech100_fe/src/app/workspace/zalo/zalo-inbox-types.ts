import type { ServerSentEvent } from "@/lib/sse-client";
import { resolveZaloConnected } from "@/lib/zalo-connection-status";
import type { MemberZaloConversation, ZaloAccountStatus } from "@/services/organizationsService";
import type { ZaloCallInfo } from "./zalo-call-card";
import { mergeZaloMessagePages } from "./zalo-inbox-state";
import type { ZaloVoice } from "./zalo-voice-player";

export type ZaloAccount = {
  accountId: string;
  connected: boolean;
  displayName?: string | null;
  avatarUrl?: string | null;
  /** When a sync last completed for this nick; null means never. */
  lastSyncedAt?: string | null;
};

export function isDemoZaloAccount(name?: string | null) {
  return name?.startsWith("[DEMO]") ?? false;
}

/** Whether the composer should even attempt to send right now. */
export function canAttemptSend(status: ZaloAccountStatus) {
  return status === "connected" || status === "reconnecting";
}

/**
 * Whether tapping the composer should kick off a fresh reconnect attempt.
 * Not for `reconnecting` (already in progress server-side) or `connecting`/
 * `waiting_for_qr_scan` (mid-handshake already) — only for the states that
 * are otherwise just sitting there dead.
 */
export function needsManualReconnect(status: ZaloAccountStatus) {
  return status === "disconnected" || status === "expired" || status === "error";
}

/** Short badge/status text — same distinctions as `accountBlockedSendMessage`, for display rather than an error. */
export function accountStatusLabel(status: ZaloAccountStatus) {
  switch (status) {
    case "reconnecting":
      return "Đang kết nối lại";
    case "expired":
      return "Phiên đã hết hạn";
    case "error":
      return "Lỗi kết nối";
    case "connecting":
      return "Đang kết nối";
    case "waiting_for_qr_scan":
      return "Chờ quét QR";
    default:
      return "Mất kết nối";
  }
}

/** User-facing reason sending is blocked outright (status is neither connected nor reconnecting). */
export function accountBlockedSendMessage(status: ZaloAccountStatus) {
  switch (status) {
    case "expired":
      return "Phiên đăng nhập Zalo đã hết hạn — vui lòng quét lại mã QR trong Cài đặt.";
    case "error":
      return "Nick Zalo gặp lỗi kết nối — vui lòng kiểm tra lại trong Cài đặt.";
    case "connecting":
      return "Nick Zalo đang kết nối, vui lòng đợi trong giây lát.";
    case "waiting_for_qr_scan":
      return "Nick Zalo đang chờ quét mã QR trong Cài đặt.";
    default:
      return "Nick Zalo này đang mất kết nối.";
  }
}

/** A Zalo user found by phone number, with the searching nick's relationship to them. */
export type ZaloContactSearchResult = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  isFriend: boolean;
  isRequested: boolean;
  isRequesting: boolean;
};

/** How a friend request actually landed — see the backend's own doc for why it isn't always "sent". */
export type ZaloFriendRequestOutcome =
  | "sent"
  | "already_friends"
  | "blocked"
  | "accepted_their_request";

export function friendRequestOutcomeLabel(outcome: string): string {
  switch (outcome as ZaloFriendRequestOutcome) {
    case "sent":
      return "Đã gửi lời mời kết bạn.";
    case "already_friends":
      return "Hai bạn đã là bạn bè.";
    case "blocked":
      return "Không gửi được lời mời — người này có thể đã chặn bạn.";
    case "accepted_their_request":
      return "Người này đã gửi lời mời trước — đã chấp nhận kết bạn với họ.";
    default:
      return "Đã gửi lời mời kết bạn.";
  }
}

/**
 * Zalo's own payload for a non-text message: `href` is the file, `thumb` a
 * preview image, `title` the filename or link title. `pendingUpload` marks our
 * local placeholder for a file we just sent, before Zalo echoes back its url.
 */
export type ZaloAttachment = {
  filename?: string;
  fileName?: string;
  fileUrl?: string;
  photoUrl?: string;
  hdUrl?: string;
  thumbnailUrl?: string;
  mimeType?: string;
  fileSize?: number;
  contactUid?: string;
  phone?: string;
  qrCodeUrl?: string;
  gUid?: string;
  userId?: string | number;
  uid?: string;
  avatar?: string;
  avatarUrl?: string;
  displayName?: string;
  zaloName?: string;
  params?: string | Record<string, unknown>;
  title?: string;
  description?: string;
  href?: string;
  thumb?: string;
  contentType?: string;
  size?: number;
  pendingUpload?: boolean;
  /** Present on a replayed `chat.undo` record: the id of the message it recalls. */
  globalMsgId?: string | number;
  /** Enriched sticker assets supplied by the personal Zalo connector. */
  url?: string;
  stickerUrl?: string;
  stickerSpriteUrl?: string;
  stickerId?: string;
  totalFrames?: number;
  duration?: number;
  width?: number;
  height?: number;
};

export type ZaloMessageReaction = {
  icon: string;
  senderId: string | null;
  senderName: string | null;
  isFromSelf: boolean;
};

/** One @mention span inside composer draft text (or a received message's body). */
export type ZaloMention = { pos: number; uid: string; len: number };

export type GroupSender = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  sourceAccountId: string;
  source?: "FRIEND_CACHE" | "GROUP_CACHE" | "ACCOUNT_CACHE";
};

export type SenderTarget = GroupSender & { conversationId: string; groupId: string };

export type ZaloMessage = {
  voice?: ZaloVoice | null;
  call?: ZaloCallInfo | null;
  canQuote?: boolean;
  quotedMessage?: { msgId?: string; uidFrom?: string; content?: string | { title?: string } } | null;
  senderId?: string | null;
  senderName?: string | null;
  senderAvatarUrl?: string | null;
  senderProfile?: GroupSender | null;
  id: string;
  /** Our own row id — what the recall and reaction endpoints address. */
  messageId: string;
  message: string | null;
  messageType: string | null;
  attachment: ZaloAttachment | null;
  sentAt: string;
  /** Non-null means the message was recalled, by us or by the other side. */
  undoneAt: string | null;
  from: {
    avatarUrl?: string | null;
    id: string | null;
    name: string | null;
    alias?: string | null;
    displayName?: string | null;
  };
  isFromSelf: boolean;
  reactions: ZaloMessageReaction[];
  /** @mentions inside `message` — group threads only. */
  mentions?: ZaloMention[];
  /**
   * Client-only: a local placeholder shown while the nick is mid-relogin
   * (`ZALO_RECONNECTING`) and the send is being retried automatically.
   */
  pending?: boolean;
};

export const REACTION_OPTIONS: { icon: string; emoji: string; label: string }[] = [
  { icon: "/-heart", emoji: "❤️", label: "Yêu thích" },
  { icon: "/-strong", emoji: "👍", label: "Thích" },
  { icon: ":>", emoji: "😆", label: "Haha" },
  { icon: ":o", emoji: "😮", label: "Wow" },
  { icon: ":-((", emoji: "😢", label: "Buồn" },
  { icon: ":-h", emoji: "😠", label: "Phẫn nộ" },
  { icon: ":-*", emoji: "😘", label: "Hôn" },
  { icon: ":')", emoji: "😂", label: "Cười ra nước mắt" },
  { icon: "/-rose", emoji: "🌹", label: "Hoa hồng" },
  { icon: "/-break", emoji: "💔", label: "Tan vỡ" },
  { icon: "/-ok", emoji: "👌", label: "Đồng ý" },
  { icon: "/-thanks", emoji: "🙏", label: "Cảm ơn" },
  { icon: ":handclap", emoji: "👏", label: "Vỗ tay" },
  { icon: "/-bd", emoji: "🎂", label: "Sinh nhật" },
];

export function emojiForReactionIcon(icon: string): string {
  return REACTION_OPTIONS.find((option) => option.icon === icon)?.emoji ?? "👍";
}

/** Preset swatches for the tag color picker — fixed order, never cycled or derived. */
export const TAG_COLOR_SWATCHES = [
  "#2563EB",
  "#16A34A",
  "#EA580C",
  "#DC2626",
  "#7C3AED",
  "#DB2777",
  "#0D9488",
  "#475569",
];

/** Folds individual reactions into one chip per distinct icon, newest-ish order. */
export function groupReactions(reactions: ZaloMessageReaction[]) {
  const byIcon = new Map<
    string,
    {
      icon: string;
      count: number;
      includesSelf: boolean;
      senderNames: string[];
    }
  >();
  for (const reaction of reactions) {
    const group = byIcon.get(reaction.icon) ?? {
      icon: reaction.icon,
      count: 0,
      includesSelf: false,
      senderNames: [],
    };
    group.count += 1;
    group.includesSelf = group.includesSelf || reaction.isFromSelf;
    group.senderNames.push(
      reaction.isFromSelf ? "Bạn" : (reaction.senderName ?? "Người dùng Zalo"),
    );
    byIcon.set(reaction.icon, group);
  }
  return Array.from(byIcon.values());
}

export type ZaloTag = {
  id: string;
  name: string;
  color: string;
};

/** One group member's "đã xem" state, as reported by the inbox API. */
export type ZaloSeenByEntry = {
  memberId: string;
  name: string | null;
  avatarUrl: string | null;
  seenMessageId: string;
  seenAt: string;
};

export type ZaloGroupMember = {
  userId: string;
  displayName: string | null;
  zaloName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
};

export type ContactProfile = {
  userId: string;
  sourceAccountId?: string;
  displayName: string | null;
  avatarUrl?: string | null;
  avatar: string | null;
  avatarFallbackUrl?: string | null;
  coverUrl?: string | null;
  cover: string | null;
  phone: string | null;
  dateOfBirthText: string | null;
  status: string | null;
  isFriend: boolean | null;
  tags?: ZaloTag[];
};

export type GroupMembersResponse = {
  conversationId: string;
  groupId: string;
  sourceAccountId: string;
  members: GroupSender[];
  totalMembers: number | null;
  completeness: "COMPLETE" | "PARTIAL";
  status: string;
};

export type ZaloGroupMetadata = {
  groupId: string;
  name: string | null;
  avatarUrl: string | null;
  avatarFallbackUrl: string | null;
  memberCount: number | null;
  syncedAt: string | null;
  status: string;
};

export type ZaloIdentityProfile = {
  threadType: "USER" | "GROUP";
  userId: string | null;
  displayName: string | null;
  zaloName: string | null;
  alias: string | null;
  avatarUrl: string | null;
  avatarFallbackUrl: string | null;
  coverUrl: string | null;
  phoneNumber: string | null;
  dateOfBirthText: string | null;
  status: string | null;
  isFriend: boolean | null;
  group: {
    groupId: string;
    name: string | null;
    description: string | null;
    avatarUrl: string | null;
    avatarFallbackUrl?: string | null;
    members: ZaloGroupMember[];
    totalMembers: number | null;
    metadataSyncedAt?: string | null;
  } | null;
};

export type ZaloConversationIdentity = {
  avatarUrl: string | null;
  avatarFallbackUrl: string | null;
  dataStatus: string;
  profile: ZaloIdentityProfile;
};

export type ZaloConversationProfile = {
  conversationId: string;
  avatarFallbackUrl: string | null;
  tags: ZaloTag[];
  dataStatus: string;
  identity: ZaloConversationIdentity;
  profile: ZaloIdentityProfile;
};

export type ZaloConversation = {
  conversationId: string;
  threadId: string;
  threadType: "USER" | "GROUP";
  name: string | null;
  alias?: string | null;
  displayName?: string | null;
  profileName?: string | null;
  avatarUrl: string | null;
  avatarFallbackUrl?: string | null;
  sourceAccountId?: string;
  identity?: ZaloConversationIdentity;
  groupMetadata?: ZaloGroupMetadata | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  /** True when the peer wrote last and this nick hasn't replied yet. */
  needsReply: boolean;
  /** The newest message of ours the peer has seen ("đã xem") — matches a `ZaloMessage.id`. */
  peerSeenMessageId?: string | null;
  peerSeenAt?: string | null;
  /** GROUP threads only: who has seen which message so far, one entry per member. */
  seenBy?: ZaloSeenByEntry[];
  unreadCount: number;
  markedUnreadAt?: string | null;
  pinnedAt: string | null;
  messageCount: number;
  account: {
    accountId: string;
    name: string | null;
    avatarUrl: string | null;
    status: ZaloAccountStatus;
    connected?: boolean;
  };
  tags: ZaloTag[];
  messages: ZaloMessage[];
  viewedAsUserId?: string;
};

export type ZaloSyncResult = {
  accountId: string;
  groupsSynced: number;
  threadsDiscovered: number;
  messagesSynced: number;
  profilesRefreshed: number;
  failures: Array<{ threadId: string; message: string }>;
};

export type ZaloSyncResponse = {
  results?: ZaloSyncResult[];
  skipped?: string[];
};

export type FilterValue = "all" | "unread" | "important";

export const IMPORTANT_STORAGE_KEY = "martech100.zalo-inbox.important";
export const RESOLVED_STORAGE_KEY = "martech100.zalo-inbox.resolved";

export type DateFilterPreset = "all" | "7d" | "this_week" | "this_month" | "30d" | "custom";

export const DATE_FILTER_PRESETS: { value: DateFilterPreset; label: string }[] = [
  { value: "all", label: "Mọi thời gian" },
  { value: "7d", label: "7 ngày qua" },
  { value: "this_week", label: "Tuần này" },
  { value: "this_month", label: "Tháng này" },
  { value: "30d", label: "30 ngày qua" },
  { value: "custom", label: "Chọn ngày" },
];

export function resolveDateFilterRange(
  preset: DateFilterPreset,
  customFrom: string,
  customTo: string,
): { from: Date | null; to: Date | null } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case "7d": {
      const from = new Date(startOfToday);
      from.setDate(from.getDate() - 6);
      return { from, to: null };
    }
    case "this_week": {
      const weekday = (startOfToday.getDay() + 6) % 7;
      const from = new Date(startOfToday);
      from.setDate(from.getDate() - weekday);
      return { from, to: null };
    }
    case "this_month":
      return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
    case "30d": {
      const from = new Date(startOfToday);
      from.setDate(from.getDate() - 29);
      return { from, to: null };
    }
    case "custom":
      return {
        from: customFrom ? new Date(`${customFrom}T00:00:00`) : null,
        to: customTo ? new Date(`${customTo}T23:59:59.999`) : null,
      };
    default:
      return { from: null, to: null };
  }
}

export function readStoredIds(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [],
    );
  } catch {
    return new Set<string>();
  }
}

export function writeStoredIds(key: string, ids: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage can be unavailable (private mode); the flag still works for this session.
  }
}

export function toggleInSet(current: Set<string>, id: string) {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export type ZaloRealtimeEventType =
  | "message:new"
  | "message:update"
  | "reaction"
  | "undo"
  | "conversation:update";

export type ZaloRealtimePayload = {
  conversationId?: string;
  threadId?: string;
  messageId?: string;
  persistedAt?: string;
  undoneAt?: string;
};

export type ZaloBackfillResult = {
  messagesSynced: number;
  hasMore: boolean;
  nextCursor: string | null;
};

export const REALTIME_EVENT_TYPES = new Set<ZaloRealtimeEventType>([
  "message:new",
  "message:update",
  "reaction",
  "undo",
  "conversation:update",
]);

export const REALTIME_REFRESH_DEBOUNCE_MS = 60;
export const OLDER_PAGE_SIZE = 20;
export const CONVERSATIONS_PAGE_SIZE = 30;
export const CONVERSATION_LIST_SCROLL_THRESHOLD = 160;
export const SYNC_SUMMARY_MS = 8_000;
export const MAX_ATTACHMENT_BYTES = 1024 * 1024 * 1024;
export const CONVERSATION_PARAM = "conversation";

export function formatDate(value?: string | null) {
  if (!value) return "Không rõ thời gian";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

const messageClock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" });
export function formatMessageTime(value: string) {
  return messageClock.format(new Date(value));
}

export function formatConversationTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút`;
  if (minutes < 1440) return formatMessageTime(value);
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

const fullDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayDifference(date: Date, now: Date) {
  return Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
}

export type ZaloMessageDayGroup = {
  key: string;
  label: string;
  messages: ZaloMessage[];
};

/** Splits Zalo messages into day buckets labelled "Hôm nay", "Hôm qua", or dd/MM/yyyy. */
export function groupZaloMessagesByDay(
  messages: ZaloMessage[],
  now = new Date(),
): ZaloMessageDayGroup[] {
  const groups: ZaloMessageDayGroup[] = [];
  for (const message of messages) {
    const parsed = message.sentAt ? new Date(message.sentAt) : null;
    const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
    const key = date ? String(startOfDay(date)) : "unknown";
    let label = "Không rõ thời gian";
    if (date) {
      const diff = dayDifference(date, now);
      label = diff <= 0 ? "Hôm nay" : diff === 1 ? "Hôm qua" : fullDateFormatter.format(date);
    }
    const last = groups.at(-1);
    if (last && last.key === key) last.messages.push(message);
    else groups.push({ key, label, messages: [message] });
  }
  return groups;
}

export function conversationDisplayName(conversation: ZaloConversation): string {
  if (conversation.threadType === "GROUP" && conversation.groupMetadata?.name?.trim()) {
    return conversation.groupMetadata.name.trim();
  }
  return (
    conversation.alias?.trim() ||
    conversation.displayName?.trim() ||
    conversation.profileName?.trim() ||
    conversation.name?.trim() ||
    "Người dùng Zalo"
  );
}

export function conversationAvatarUrl(conversation: ZaloConversation): string | null {
  if (conversation.threadType === "GROUP") {
    return (
      conversation.groupMetadata?.avatarUrl ??
      conversation.identity?.profile.group?.avatarUrl ??
      conversation.avatarUrl
    );
  }
  return conversation.identity?.avatarUrl ?? conversation.avatarUrl;
}

export function conversationAvatarFallbackUrl(conversation: ZaloConversation): string | null {
  if (conversation.threadType === "GROUP") {
    return (
      conversation.groupMetadata?.avatarFallbackUrl ??
      conversation.identity?.profile.group?.avatarFallbackUrl ??
      conversation.avatarFallbackUrl ??
      null
    );
  }
  return conversation.identity?.avatarFallbackUrl ?? conversation.avatarFallbackUrl ?? null;
}

export function senderDisplayName(
  message: ZaloMessage,
  conversation?: ZaloConversation,
): string {
  if (!message.isFromSelf && conversation?.threadType === "USER") {
    return conversationDisplayName(conversation);
  }
  return (
    message.senderName?.trim() ||
    message.from.alias?.trim() ||
    message.from.displayName?.trim() ||
    message.from.name?.trim() ||
    (message.isFromSelf ? "Bạn" : "Người dùng Zalo")
  );
}

export function safeUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export const CONTACT_PAYLOAD_KEYS = ["phone", "qrCodeUrl", "gUid", "contactUid", "userId"] as const;

export type ZaloContactCard = {
  name: string | null;
  consumedText: boolean;
  phone: string | null;
  avatarUrl: string | null;
  qrCodeUrl: string | null;
  userId: string | null;
};

export function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object") return value as Record<string, unknown>;
  if (typeof value !== "string" || !/^\s*\{/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function contactFields(attachment: ZaloAttachment): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  const nested: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attachment as Record<string, unknown>)) {
    const parsed = typeof value === "string" || key === "params" ? parseJsonObject(value) : null;
    if (parsed) Object.assign(nested, parsed);
    else flat[key] = value;
  }
  return { ...flat, ...nested };
}

export function formatPhoneNumber(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  const local = digits.startsWith("+84") ? `0${digits.slice(3)}` : digits;
  if (/^0\d{9}$/.test(local)) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  return phone.trim();
}

export function zaloContactCard(
  message: Pick<ZaloMessage, "message" | "messageType" | "attachment">,
): ZaloContactCard | null {
  const attachment = message.attachment;
  const text = message.message?.trim() ?? "";
  const brace = text.indexOf("{");
  const embedded = brace >= 0 ? parseJsonObject(text.slice(brace)) : null;
  const fromText =
    embedded &&
    CONTACT_PAYLOAD_KEYS.some(
      (key) => typeof embedded[key] === "string" || typeof embedded[key] === "number",
    )
      ? embedded
      : null;
  const textName = (fromText ? text.slice(0, brace) : text).trim();
  const fields = {
    ...(attachment ? contactFields(attachment) : {}),
    ...(fromText ? contactFields(fromText as ZaloAttachment) : {}),
  };
  const read = (key: string): string | null => {
    const value = fields[key];
    if (typeof value === "number") return String(value);
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };

  const phone = read("phone");
  const qrCodeUrl = safeUrl(read("qrCodeUrl") ?? undefined);
  const userId = read("contactUid") ?? read("userId") ?? read("uid") ?? read("gUid");
  const action = read("action");
  if (action && !/user/i.test(action)) return null;

  const isContact =
    message.messageType === "chat.recommended" ||
    Boolean(
      (attachment || fromText) &&
        (read("contactUid") ||
          read("gUid") ||
          qrCodeUrl ||
          (phone && !read("href") && !read("fileUrl") && !read("photoUrl") && !read("url"))),
    );
  if (!isContact) return null;

  const rawName =
    read("displayName") ??
    read("zaloName") ??
    read("description") ??
    (textName ? textName : null) ??
    read("title");
  const name = rawName && !rawName.startsWith("{") ? rawName : null;

  return {
    name,
    consumedText: Boolean(fromText) || (name !== null && name === text),
    phone,
    avatarUrl: safeUrl(
      read("avatar") ?? read("avatarUrl") ?? read("thumb") ?? read("thumbnailUrl") ?? undefined,
    ),
    qrCodeUrl,
    userId,
  };
}

export function readableMessageText(
  message: Pick<ZaloMessage, "message" | "messageType" | "attachment">,
) {
  const value = message.message?.trim();
  if (!value || message.messageType === "chat.sticker") return null;

  if (
    (message.attachment || (message.messageType && message.messageType !== "chat.text")) &&
    /^(?:\{|\[)/.test(value)
  ) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === "object") return null;
    } catch {
      // It only looked like JSON; keep the user's original text.
    }
  }

  if (zaloContactCard(message)?.consumedText) return null;

  return value;
}

const HTTP_URL_PATTERN = /https?:\/\/[^\s<>"')]+/gi;

export function messageLinks(value?: string | null) {
  const seen = new Set<string>();
  return (value?.match(HTTP_URL_PATTERN) ?? [])
    .map((candidate) => safeUrl(candidate))
    .filter((url): url is string => Boolean(url))
    .filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    })
    .slice(0, 2);
}

export function formatBytes(size?: number) {
  if (!size || size <= 0) return null;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function conversationPreview(conversation: ZaloConversation) {
  const latest = conversation.messages.at(-1);
  if (latest) {
    if (latest.undoneAt) return "Tin nhắn đã được thu hồi";
    if (latest.call) return latest.call.missed ? "[Cuộc gọi nhỡ]" : "[Cuộc gọi]";
    const contact = zaloContactCard(latest);
    if (contact) return `[Danh thiếp] ${contact.name ?? contact.phone ?? "Zalo"}`;
    const text = readableMessageText(latest);
    if (text) return text;
    if (latest.messageType === "chat.sticker") return "[Sticker]";
    if (latest.attachment?.contentType?.startsWith("image/")) return "[Hình ảnh]";
    if (latest.attachment?.contentType?.startsWith("video/")) return "[Video]";
    if (latest.attachment) return `[${latest.attachment.title?.trim() || "Tệp đính kèm"}]`;
  }

  const fallback = conversation.lastMessage?.trim();
  if (!fallback) return "Chưa có nội dung";
  const fallbackContact = zaloContactCard({ message: fallback, messageType: null, attachment: null });
  if (fallbackContact) return `[Danh thiếp] ${fallbackContact.name ?? fallbackContact.phone ?? "Zalo"}`;
  if (/^(?:\{|\[)/.test(fallback)) {
    try {
      const parsed: unknown = JSON.parse(fallback);
      if (parsed && typeof parsed === "object") return "[Nội dung đính kèm]";
    } catch {
      // Keep normal text that merely starts with a brace/bracket.
    }
  }
  return fallback;
}

export function sortConversations(items: ZaloConversation[]): ZaloConversation[] {
  return [...items].sort((left, right) => {
    const manualOrder = (right.markedUnreadAt ?? "").localeCompare(left.markedUnreadAt ?? "");
    if (manualOrder) return manualOrder;
    const pinOrder = Number(Boolean(right.pinnedAt)) - Number(Boolean(left.pinnedAt));
    if (pinOrder !== 0) return pinOrder;
    return (
      (right.lastMessageAt ? Date.parse(right.lastMessageAt) : 0) -
      (left.lastMessageAt ? Date.parse(left.lastMessageAt) : 0)
    );
  });
}

export function normalizeConversationConnection(conversation: ZaloConversation): ZaloConversation {
  return {
    ...conversation,
    account: { ...conversation.account, connected: resolveZaloConnected(conversation.account) },
  };
}

export function realtimePayload(event: ServerSentEvent): ZaloRealtimePayload {
  return event.data && typeof event.data === "object" ? (event.data as ZaloRealtimePayload) : {};
}

export function resolveUndoRecords(messages: ZaloMessage[]): ZaloMessage[] {
  const undoneAtById = new Map<string, string>();
  for (const message of messages) {
    if (message.messageType !== "chat.undo") continue;
    const target = message.attachment?.globalMsgId;
    if (target === undefined || target === null) continue;
    undoneAtById.set(String(target), message.sentAt);
  }
  if (undoneAtById.size === 0) return messages;
  return messages
    .filter((message) => message.messageType !== "chat.undo")
    .map((message) => {
      const undoneAt = undoneAtById.get(message.id);
      return undoneAt && !message.undoneAt ? { ...message, undoneAt } : message;
    });
}

export function mergeMessages(previous: ZaloMessage[], incoming: ZaloMessage[]): ZaloMessage[] {
  return resolveUndoRecords(mergeZaloMessagePages(previous, incoming));
}

export function toZaloConversation(
  conversation: MemberZaloConversation,
  viewedAsUserId: string,
): ZaloConversation {
  return normalizeConversationConnection({
    ...conversation,
    pinnedAt: conversation.pinnedAt ?? null,
    messages: conversation.messages as unknown as ZaloMessage[],
    viewedAsUserId,
  });
}
