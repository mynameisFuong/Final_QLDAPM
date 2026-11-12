"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Search, Star, PanelRight, Pin, Settings2 } from "lucide-react";
import { InboxDialog, ZaloSharedMedia } from "./zalo-shared-media";
import { ZaloCustomerContext } from "./zalo-customer-context";
import inboxStyles from "./zalo-inbox.module.css";
import { ApiError, apiFetch } from "@/lib/api-client";
import { consumeEventStream, type ServerSentEvent } from "@/lib/sse-client";
import { useAuth } from "@/context/AuthContext";
import { useOrganization } from "@/context/OrganizationContext";
import {
  createMemberZaloTag,
  deleteMemberZaloTag,
  getMemberZaloOlderMessages,
  listMemberZaloConversations,
  listMemberZaloTags,
  reactToMemberZaloMessage,
  sendMemberZaloMessage,
  setMemberConversationPinned,
  setMemberConversationTags,
  undoMemberZaloMessage,
  updateMemberZaloTag,
  type MemberZaloConversation,
  type ZaloAccountStatus,
} from "@/services/organizationsService";
import { getZaloPersonalErrorMessage, reconnectZaloPersonalAccount } from "@/services/integrations";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useChatViewport } from "@/app/components/use-chat-viewport";
import { resolveZaloConnected } from "@/lib/zalo-connection-status";
import { useDismiss } from "@/app/workspace/facebook/inbox/chat-popover";
import { useImagePreview, usePasteImage } from "@/app/workspace/facebook/inbox/clipboard-image";
import { MemberFilterDropdown } from "@/app/workspace/facebook/inbox/member-filter-dropdown";
import { ZaloChatComposer } from "./zalo-chat-composer";
import { ZaloContextPanel } from "./zalo-context-panel";
import { ZaloThreadSearch } from "./zalo-thread-search";
import type { ZaloToolTab } from "./zalo-conversation-tools";
import { ZaloVoicePlayer, type ZaloVoice } from "./zalo-voice-player";
import { ZaloCallCard, type ZaloCallInfo } from "./zalo-call-card";
import { ZaloInfoSection } from "./zalo-info-section";
import { ZaloFileCard } from "./zalo-file-card";
import { ZaloMessageActions, ZaloPinsBar, type PhaseACapabilities } from "./zalo-phase-a";
import { ZaloSelectionBar, canForwardMessage } from "./zalo-message-actions";
import { mergeUploadResult, validateZaloUpload, type BackendFileStatus, type QueuedZaloFile } from "./zalo-phase-a-state";
import { ZaloInboxContactTools } from "./zalo-contact-tools";
import { ZaloAddMembersDialog } from "./zalo-add-members-dialog";
import { assertConfirmedZaloSend, isConfirmedZaloAction, isCurrentGroupSender, isMatchingSenderProfile, shouldShowNoZaloAccount, mergeZaloMessagePages } from "./zalo-inbox-state";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CloseIcon,
  DownloadIcon,
  FilterIcon,
  InboxIcon,
  LinkIcon,
  MessageIcon,
  MoreIcon,
  PinIcon,
  RefreshIcon,
  TrashIcon,
  UserPlusIcon,
} from "@/app/workspace/components/icons";

const ZaloConversationTools = dynamic(() => import("./zalo-conversation-tools"), { loading: () => <p role="status">Đang tải công cụ…</p> });

/**
 * Reads the Zalo inbox straight from the backend. A 404 here is never "no
 * conversations" (the backend answers an empty array for that) — it means
 * the Zalo inbox routes aren't deployed on this backend build, so this
 * degrades to an empty inbox instead of surfacing a scary error.
 */
async function fetchZaloConversations<
  T extends { conversations?: ZaloConversation[] },
>(params: URLSearchParams, signal?: AbortSignal): Promise<T & { inboxUnavailable?: boolean }> {
  try {
    return await apiFetch<T>(`inbox/zalo/conversations?${params.toString()}`, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { conversations: [], inboxUnavailable: true } as unknown as T & { inboxUnavailable: boolean };
    }
    throw error;
  }
}

type ZaloAccount = {
  accountId: string;
  connected: boolean;
  displayName?: string | null;
  avatarUrl?: string | null;
  /** When a sync last completed for this nick; null means never. */
  lastSyncedAt?: string | null;
};

/** Whether the composer should even attempt to send right now. */
function canAttemptSend(status: ZaloAccountStatus) {
  return status === "connected" || status === "reconnecting";
}

/**
 * Whether tapping the composer should kick off a fresh reconnect attempt.
 * Not for `reconnecting` (already in progress server-side) or `connecting`/
 * `waiting_for_qr_scan` (mid-handshake already) — only for the states that
 * are otherwise just sitting there dead.
 */
function needsManualReconnect(status: ZaloAccountStatus) {
  return status === "disconnected" || status === "expired" || status === "error";
}

/** Short badge/status text — same distinctions as `accountBlockedSendMessage`, for display rather than an error. */
function accountStatusLabel(status: ZaloAccountStatus) {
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
function accountBlockedSendMessage(status: ZaloAccountStatus) {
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
type ZaloContactSearchResult = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  isFriend: boolean;
  isRequested: boolean;
  isRequesting: boolean;
};

/** How a friend request actually landed — see the backend's own doc for why it isn't always "sent". */
type ZaloFriendRequestOutcome =
  | "sent"
  | "already_friends"
  | "blocked"
  | "accepted_their_request";

function friendRequestOutcomeLabel(outcome: string): string {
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
type ZaloAttachment = {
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
  /**
   * A shared contact (`chat.recommended`): Zalo sends the contact's own
   * fields either flattened onto the attachment or nested in `params` as a
   * JSON string, so both shapes are read — see `zaloContactCard`.
   */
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

type ZaloMessageReaction = {
  icon: string;
  senderId: string | null;
  senderName: string | null;
  isFromSelf: boolean;
};

type ZaloMessage = {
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
   * Never set by the backend — stripped once the retry lands or gives up.
   */
  pending?: boolean;
};

/**
 * A curated subset of zca-js's `Reactions` enum (the icon codes Zalo itself
 * expects), mapped to the emoji Messenger-style pickers use. Sending any
 * other icon code still round-trips correctly — this is only what the FE
 * offers to tap.
 */
const REACTION_OPTIONS: { icon: string; emoji: string; label: string }[] = [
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

function emojiForReactionIcon(icon: string): string {
  return REACTION_OPTIONS.find((option) => option.icon === icon)?.emoji ?? "👍";
}

/** Preset swatches for the tag color picker — fixed order, never cycled or derived. */
const TAG_COLOR_SWATCHES = [
  "#2563EB", // xanh dương
  "#16A34A", // xanh lá
  "#EA580C", // cam
  "#DC2626", // đỏ
  "#7C3AED", // tím
  "#DB2777", // hồng
  "#0D9488", // xanh ngọc
  "#475569", // xám
];

/** Folds individual reactions into one chip per distinct icon, newest-ish order. */
function groupReactions(reactions: ZaloMessageReaction[]) {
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

type ZaloTag = {
  id: string;
  name: string;
  color: string;
};

/** One group member's "đã xem" state, as reported by the inbox API. */
type ZaloSeenByEntry = {
  memberId: string;
  name: string | null;
  avatarUrl: string | null;
  seenMessageId: string;
  seenAt: string;
};

/** One @mention span inside composer draft text (or a received message's body). */
type ZaloMention = { pos: number; uid: string; len: number };

type ZaloGroupMember = {
  userId: string;
  displayName: string | null;
  zaloName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
};

type GroupSender = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  sourceAccountId: string;
  source?: "FRIEND_CACHE" | "GROUP_CACHE" | "ACCOUNT_CACHE";
};

type SenderTarget = GroupSender & { conversationId: string; groupId: string };
type ContactProfile = {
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
type GroupMembersResponse = {
  conversationId: string;
  groupId: string;
  sourceAccountId: string;
  members: GroupSender[];
  totalMembers: number | null;
  completeness: "COMPLETE" | "PARTIAL";
  status: string;
};

type ZaloGroupMetadata = {
  groupId: string;
  name: string | null;
  avatarUrl: string | null;
  avatarFallbackUrl: string | null;
  memberCount: number | null;
  syncedAt: string | null;
  status: string;
};

type ZaloIdentityProfile = {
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

type ZaloConversationIdentity = {
  avatarUrl: string | null;
  avatarFallbackUrl: string | null;
  dataStatus: string;
  profile: ZaloIdentityProfile;
};

type ZaloConversationProfile = {
  conversationId: string;
  avatarFallbackUrl: string | null;
  tags: ZaloTag[];
  dataStatus: string;
  identity: ZaloConversationIdentity;
  profile: ZaloIdentityProfile;
};

type ZaloConversation = {
  conversationId: string;
  threadId: string;
  threadType: "USER" | "GROUP";
  name: string | null;
  /** Optional explicit fields for forward-compatible alias-aware responses. */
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
  pinnedAt: string | null;
  messageCount: number;
  account: {
    accountId: string;
    name: string | null;
    avatarUrl: string | null;
    status: ZaloAccountStatus;
    /** Derived by `normalizeConversationConnection` via `resolveZaloConnected`; absent on a freshly-fetched conversation. */
    connected?: boolean;
  };
  tags: ZaloTag[];
  messages: ZaloMessage[];
  /**
   * Set only in org-admin "view other members" mode: whose inbox this
   * conversation came from, so a scroll-older fetch or a re-select can hit
   * that member's own read-only endpoint rather than a single global one —
   * several members' conversations can be mixed into one list at once.
   */
  viewedAsUserId?: string;
};

type ZaloSyncResult = {
  accountId: string;
  groupsSynced: number;
  threadsDiscovered: number;
  messagesSynced: number;
  profilesRefreshed: number;
  failures: Array<{ threadId: string; message: string }>;
};

type ZaloSyncResponse = {
  results?: ZaloSyncResult[];
  skipped?: string[];
};

type FilterValue = "all" | "unread" | "important";

/** Per-browser flags. The Zalo inbox API has no "important"/"resolved" fields, so these are kept locally and never sent anywhere. */
const IMPORTANT_STORAGE_KEY = "martech100.zalo-inbox.important";
const RESOLVED_STORAGE_KEY = "martech100.zalo-inbox.resolved";

type DateFilterPreset = "all" | "7d" | "this_week" | "this_month" | "30d" | "custom";

const DATE_FILTER_PRESETS: { value: DateFilterPreset; label: string }[] = [
  { value: "all", label: "Mọi thời gian" },
  { value: "7d", label: "7 ngày qua" },
  { value: "this_week", label: "Tuần này" },
  { value: "this_month", label: "Tháng này" },
  { value: "30d", label: "30 ngày qua" },
  { value: "custom", label: "Chọn ngày" },
];

/**
 * Inclusive [from, to] window for a date-filter preset — both null means no
 * filter. The relative presets (7d/30d/this_week/this_month) are open-ended
 * (`to: null`) so a conversation from "today" still matches; only "custom"
 * can bound both ends.
 */
function resolveDateFilterRange(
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
      // Monday-start week, matching Vietnamese convention.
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

function readStoredIds(key: string): Set<string> {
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

function writeStoredIds(key: string, ids: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage can be unavailable (private mode); the flag still works for this session.
  }
}

function toggleInSet(current: Set<string>, id: string) {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

type ZaloRealtimeEventType =
  "message:new" | "message:update" | "reaction" | "undo" | "conversation:update";

type ZaloRealtimePayload = {
  conversationId?: string;
  threadId?: string;
  messageId?: string;
  persistedAt?: string;
  undoneAt?: string;
};

type ZaloBackfillResult = {
  messagesSynced: number;
  hasMore: boolean;
  nextCursor: string | null;
};

const REALTIME_EVENT_TYPES = new Set<ZaloRealtimeEventType>([
  "message:new",
  "message:update",
  "reaction",
  "undo",
  "conversation:update",
]);

const REALTIME_REFRESH_DEBOUNCE_MS = 60;
const OLDER_PAGE_SIZE = 20;
/** Matches the backend default in `ZaloInboxQueryService.listConversations`. */
const CONVERSATIONS_PAGE_SIZE = 30;
/** Load the next page once the list is scrolled within this many px of the bottom. */
const CONVERSATION_LIST_SCROLL_THRESHOLD = 160;
const SYNC_SUMMARY_MS = 8_000;
/**
 * Fallback for the backend's own cap (`multiFileSend.maxFileBytes`), used
 * only until capabilities load. Zalo itself accepts up to 1 GB.
 */
const MAX_ATTACHMENT_BYTES = 1024 * 1024 * 1024;
/** Query param carrying the open thread, so the URL is shareable. */
export const CONVERSATION_PARAM = "conversation";

function formatDate(value?: string | null) {
  if (!value) return "Không rõ thời gian";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

const messageClock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" });
function formatMessageTime(value: string) {
  return messageClock.format(new Date(value));
}
function formatConversationTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút`;
  if (minutes < 1440) return formatMessageTime(value);
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function conversationDisplayName(conversation: ZaloConversation): string {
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

function conversationAvatarUrl(conversation: ZaloConversation): string | null {
  if (conversation.threadType === "GROUP") {
    return (
      conversation.groupMetadata?.avatarUrl ??
      conversation.identity?.profile.group?.avatarUrl ??
      conversation.avatarUrl
    );
  }
  return conversation.identity?.avatarUrl ?? conversation.avatarUrl;
}

function conversationAvatarFallbackUrl(conversation: ZaloConversation): string | null {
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

function senderDisplayName(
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

function readableMessageText(message: Pick<ZaloMessage, "message" | "messageType" | "attachment">) {
  const value = message.message?.trim();
  if (!value || message.messageType === "chat.sticker") return null;

  // Connector payloads for non-text messages can be JSON strings on older
  // backend versions. Never leak that transport representation into chat.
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

  // A shared contact arrives either with the contact's name as the message
  // text or with the whole payload as JSON in it. Either way the card shows
  // it, so the bubble must not repeat the name — or print the JSON.
  if (zaloContactCard(message)?.consumedText) return null;

  return value;
}

/**
 * `readableMessageText` as styled nodes, with any @mentions bolded — each
 * span is re-validated against the live text before rendering (same
 * leading-trim shift and "still starts with @" check `handleSend` applies)
 * so a corrupted or stale span just falls back to plain text instead of
 * highlighting the wrong substring.
 */
function renderMessageText(message: ZaloMessage): ReactNode {
  const text = readableMessageText(message);
  if (!text) return null;
  const raw = message.message ?? "";
  const leadingTrim = raw.length - raw.trimStart().length;
  const mentions = (message.mentions ?? [])
    .map((mention) => ({ ...mention, pos: mention.pos - leadingTrim }))
    .filter(
      (mention) =>
        mention.pos >= 0 &&
        mention.len > 0 &&
        mention.pos + mention.len <= text.length &&
        text.charAt(mention.pos) === "@",
    )
    .sort((a, b) => a.pos - b.pos);
  if (mentions.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  mentions.forEach((mention, index) => {
    if (mention.pos < cursor) return; // overlapping/out-of-order — skip rather than mis-render
    if (mention.pos > cursor) nodes.push(text.slice(cursor, mention.pos));
    nodes.push(
      <strong key={`mention-${index}`} className="font-semibold">
        {text.slice(mention.pos, mention.pos + mention.len)}
      </strong>,
    );
    cursor = mention.pos + mention.len;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function conversationPreview(conversation: ZaloConversation) {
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

/** Pinned threads always lead; each section is newest-message first. */
function sortConversations(items: ZaloConversation[]): ZaloConversation[] {
  return [...items].sort((left, right) => {
    const pinOrder = Number(Boolean(right.pinnedAt)) - Number(Boolean(left.pinnedAt));
    if (pinOrder !== 0) return pinOrder;
    return (
      (right.lastMessageAt ? Date.parse(right.lastMessageAt) : 0) -
      (left.lastMessageAt ? Date.parse(left.lastMessageAt) : 0)
    );
  });
}

function normalizeConversationConnection(conversation: ZaloConversation): ZaloConversation {
  return {
    ...conversation,
    account: { ...conversation.account, connected: resolveZaloConnected(conversation.account) },
  };
}

function realtimePayload(event: ServerSentEvent): ZaloRealtimePayload {
  return event.data && typeof event.data === "object" ? (event.data as ZaloRealtimePayload) : {};
}

function Avatar({
  name,
  url,
  fallbackUrl,
  size = 10,
}: {
  name: string;
  url?: string | null;
  fallbackUrl?: string | null;
  size?: 9 | 10 | 16 | 20;
}) {
  const dimension = size === 20 ? "h-20 w-20" : size === 16 ? "h-16 w-16" : size === 9 ? "h-9 w-9" : "h-10 w-10";
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const source = [url, fallbackUrl].find(
    (candidate) => candidate && !failedSources.includes(candidate),
  );

  if (source) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- backend supplies both the proxied Zalo URL and its safe data-URL fallback
      <img
        src={source}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => {
          setFailedSources((previous) => [...previous, source]);
        }}
        className={`${dimension} shrink-0 rounded-full object-cover`}
      />
    );
  }

  return (
    <span
      className={`flex ${dimension} shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-xs font-semibold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** A tiny stacked avatar for the "đã xem bởi" row under a group message. */
function SeenByAvatar({ entry }: { entry: ZaloSeenByEntry }) {
  const label = entry.name ?? "Thành viên";
  if (entry.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- avatar URL comes from Zalo via the MARTECH backend
      <img
        src={entry.avatarUrl}
        alt=""
        title={label}
        referrerPolicy="no-referrer"
        className="h-4 w-4 shrink-0 rounded-full object-cover ring-1 ring-white dark:ring-[#111827]"
      />
    );
  }
  return (
    <span
      title={label}
      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[8px] font-semibold text-[#0068FF] ring-1 ring-white dark:bg-blue-500/15 dark:text-blue-300 dark:ring-[#111827]"
    >
      {label.charAt(0).toUpperCase()}
    </span>
  );
}

function ConversationInfoPanel({
  conversation,
  profile,
  loading,
  error,
  onClose,
  sender,
  contactProfile,
  groupMembers,
  membersLoading,
  onOpenMember,
  readOnly,
  onJump,
  onBack,
  onTogglePin,
  important,
  resolved,
  onToggleImportant,
  onToggleResolved,
  onManage,
  onSearch,
  onTool,
}: {
  conversation: ZaloConversation;
  profile: ZaloConversationProfile | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  sender?: SenderTarget | null;
  contactProfile?: ContactProfile | null;
  groupMembers?: GroupMembersResponse | null;
  membersLoading: boolean;
  onOpenMember: (member: GroupSender) => void;
  readOnly: boolean;
  onJump: (messageId: string) => void;
  onBack: () => void;
  onTogglePin: () => void;
  important: boolean;
  resolved: boolean;
  onToggleImportant: () => void;
  onToggleResolved: () => void;
  onManage: () => void;
  onSearch: () => void;
  onTool: (tab: ZaloToolTab) => void;
}) {
  const [memberSearch, setMemberSearch] = useState("");
  const cachedProfile = conversation.identity?.profile ?? null;
  const details = sender
    ? contactProfile ? {
        ...contactProfile,
        phoneNumber: contactProfile.phone,
        avatarUrl: contactProfile.avatarUrl ?? contactProfile.avatar,
        coverUrl: contactProfile.coverUrl ?? contactProfile.cover,
        group: null,
      } : null
    : profile?.profile ?? cachedProfile;
  const group = details?.group ?? null;
  const isGroup = !sender && conversation.threadType === "GROUP";
  const memberCount = groupMembers?.totalMembers ?? conversation.groupMetadata?.memberCount ?? group?.totalMembers ?? null;
  const members = groupMembers?.members ?? group?.members ?? [];
  const name = sender ? contactProfile?.displayName ?? sender.displayName ?? "Người dùng Zalo" : conversationDisplayName(conversation);
  const avatarUrl =
    (isGroup ? conversation.groupMetadata?.avatarUrl ?? group?.avatarUrl : details?.avatarUrl) ??
    (sender ? sender.avatarUrl : conversationAvatarUrl(conversation));
  const avatarFallbackUrl =
    (isGroup
      ? conversation.groupMetadata?.avatarFallbackUrl ?? group?.avatarFallbackUrl
      : details?.avatarFallbackUrl) ?? (sender ? null : conversationAvatarFallbackUrl(conversation));
  const tags = sender ? contactProfile?.tags ?? [] : conversation.tags;

  return (
    <ZaloContextPanel title={sender ? "Profile thành viên Zalo" : isGroup ? "Thông tin nhóm Zalo" : "Thông tin khách hàng Zalo"} onClose={onClose} onBack={sender ? onBack : undefined}>
      <div className={`${inboxStyles.detailsBody} min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto [overflow-wrap:anywhere]`}>
        {details?.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- cover comes from the backend profile response
          <img key={details.coverUrl} src={details.coverUrl} alt="Ảnh bìa Profile" referrerPolicy="no-referrer"
            onError={(event) => { event.currentTarget.hidden = true; }}
            className="mb-4 h-28 w-full rounded-xl object-cover" />
        )}
        <div className="flex flex-col items-center text-center">
          <Avatar name={name} url={avatarUrl} fallbackUrl={avatarFallbackUrl} size={16} />
          <h2 className="mt-3 max-w-full break-words text-base font-semibold text-[#17243D] dark:text-slate-100">
            {name}
          </h2>
          <p className="mt-1 text-[11px] text-[#71819A] dark:text-slate-400">
            {sender ? "Người gửi tin nhắn" : isGroup ? "Nhóm Zalo" : "Hội thoại cá nhân"} · {conversation.account.name ?? "Nick Zalo"}
          </p>
          {sender && <button type="button" onClick={onBack} className="mt-2 text-xs text-blue-600">← Thông tin nhóm {conversationDisplayName(conversation)}</button>}
          {conversation.account.status !== "connected" && (
            <span className="mt-2 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              {accountStatusLabel(conversation.account.status)}
            </span>
          )}
        </div>

        {!sender && <div className={inboxStyles.profileActions}>
          <button type="button" onClick={onTogglePin} aria-pressed={Boolean(conversation.pinnedAt)}>
            <span><Pin size={19} fill={conversation.pinnedAt ? "currentColor" : "none"} /></span>
            {conversation.pinnedAt ? "Bỏ ghim" : "Ghim hội thoại"}
          </button>
          <button type="button" onClick={onToggleImportant} aria-pressed={important}><span><Star size={19} fill={important ? "currentColor" : "none"} /></span>{important ? "Bỏ quan trọng" : "Quan trọng"}</button>
          <button type="button" onClick={onToggleResolved} aria-pressed={resolved}><span><CheckCircle2 size={19} /></span>{resolved ? "Đã xử lý" : "Đánh dấu xử lý"}</button>
        </div>}

        {!sender && <ZaloInfoSection title="Tiện ích hội thoại" defaultOpen>
          <div className={inboxStyles.contextActions}>
            <button type="button" onClick={onSearch}><Search size={18} />Tìm tin nhắn</button>
            {!readOnly && <>
              <button type="button" onClick={() => onTool("preferences")}><Settings2 size={18} />Cài đặt thông báo & ghim</button>
              {isGroup && <button type="button" onClick={() => onTool("group")}>Quản lý nhóm</button>}
              <button type="button" onClick={onManage}>Tất cả tiện ích hội thoại</button>
            </>}
          </div>
        </ZaloInfoSection>}

        {loading && (
          <div className="mt-6 space-y-2" aria-label="Đang tải thông tin hội thoại">
            {[1, 2, 3].map((item) => (
              <div key={item} className="h-10 animate-pulse rounded-xl bg-[#F1F5FB] dark:bg-slate-800" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {sender ? "Profile chưa khả dụng. Đang hiển thị thông tin người gửi đã có trong nhóm." : "Không tải thêm được hồ sơ. Đang hiển thị dữ liệu đã có trong Inbox."}
          </div>
        )}

        {!loading && isGroup && (
          <div className="mt-6 space-y-4">
            <ZaloInfoSection title="Thông tin nhóm">
              {group?.description && (
                <p className="mt-2 text-[12px] leading-5 text-[#52627A] dark:text-slate-300">
                  {group.description}
                </p>
              )}
              {memberCount !== null && (
                <p className="mt-2 text-[12px] text-[#354B6B] dark:text-slate-200">
                  {memberCount} thành viên
                </p>
              )}
              {conversation.groupMetadata?.syncedAt && (
                <p className="mt-1 text-[10px] text-[#8290A8] dark:text-slate-500">
                  Metadata cập nhật {formatDate(conversation.groupMetadata.syncedAt)}
                </p>
              )}
            </ZaloInfoSection>

            {members.length > 0 ? (
              <ZaloInfoSection title={`Thành viên${memberCount === null ? "" : ` (${memberCount})`}`} defaultOpen={false}>
                {groupMembers?.completeness === "PARTIAL" && (
                  <p className="mb-2 text-[10px] text-[#71819A] dark:text-slate-400">Danh sách đã đồng bộ chưa đầy đủ.</p>
                )}
                <ul className="space-y-2">
                  <li><input aria-label="Tìm thành viên nhóm" placeholder="Tìm thành viên" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} className="mb-2 w-full rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-700" /></li>
                  {members.filter((member) => (member.displayName ?? member.userId).toLocaleLowerCase("vi").includes(memberSearch.trim().toLocaleLowerCase("vi"))).map((member) => {
                    const memberName = member.displayName ?? "Người dùng Zalo";
                    return (
                      <li key={member.userId}>
                        <button type="button" onClick={() => onOpenMember({ ...member, sourceAccountId: conversation.account.accountId })}
                          className="flex w-full items-center gap-2.5 rounded-xl bg-[#F7F9FC] p-2.5 text-left dark:bg-slate-900/70">
                        <Avatar name={memberName} url={member.avatarUrl} size={9} />
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#354B6B] dark:text-slate-200">
                          {memberName}
                        </span>
                        {"isAdmin" in member && member.isAdmin && (
                          <span className="rounded-full bg-[#E8F2FF] px-2 py-0.5 text-[9px] font-semibold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300">
                            Quản trị
                          </span>
                        )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </ZaloInfoSection>
            ) : (
              <p className="rounded-xl bg-[#F7F9FC] px-3 py-2 text-[11px] leading-5 text-[#71819A] dark:bg-slate-900/70 dark:text-slate-400">
                {membersLoading ? "Đang tải danh sách thành viên..." : "Chưa có danh sách thành viên đã đồng bộ."}
              </p>
            )}
          </div>
        )}

        {!loading && !isGroup && (
          <div className="mt-6 space-y-4">
            <ZaloInfoSection title="Thông tin cá nhân">
              <dl className="mt-3 space-y-2.5 text-[12px]">
                {details?.phoneNumber && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-slate-500">Điện thoại</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-slate-200">{details.phoneNumber}</dd>
                  </div>
                )}
                {details?.dateOfBirthText && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-slate-500">Ngày sinh</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-slate-200">{details.dateOfBirthText}</dd>
                  </div>
                )}
                {details?.isFriend !== null && details?.isFriend !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#8290A8] dark:text-slate-500">Quan hệ</dt>
                    <dd className="text-right font-medium text-[#354B6B] dark:text-slate-200">
                      {details.isFriend ? "Bạn bè trên Zalo" : "Chưa kết bạn"}
                    </dd>
                  </div>
                )}
              </dl>
              {details?.status && (
                <p className="mt-3 border-t border-[#EDF1F7] pt-3 text-[12px] leading-5 text-[#52627A] dark:border-slate-800 dark:text-slate-300">
                  {details.status}
                </p>
              )}
              {!details?.phoneNumber &&
                !details?.dateOfBirthText &&
                details?.isFriend == null &&
                !details?.status && (
                  <p className="mt-3 text-[11px] leading-5 text-[#71819A] dark:text-slate-400">
                    API chưa cung cấp thêm thông tin khách hàng cho liên hệ này.
                  </p>
                )}
            </ZaloInfoSection>
          </div>
        )}

        {!sender && !isGroup && <ZaloCustomerContext key={`crm:${conversation.conversationId}`} conversationId={conversation.conversationId} readOnly={readOnly} />}
        {!sender && <ZaloInfoSection title="Bảng tin hội thoại">
          <div className={inboxStyles.contextActions}>
            {readOnly ? <p>Chưa có API bảng tin trong chế độ xem thành viên.</p> : <>
              <button type="button" onClick={() => onTool("reminders")}>Danh sách nhắc hẹn</button>
              {isGroup && <button type="button" onClick={() => onTool("polls")}>Bình chọn nhóm</button>}
            </>}
          </div>
        </ZaloInfoSection>}
        {!sender && <>
          <ZaloSharedMedia key={`${conversation.conversationId}:media`} conversationId={conversation.conversationId} accountId={conversation.account.accountId} readOnly={readOnly} onJump={onJump} initialBucket="images" />
          <ZaloSharedMedia key={`${conversation.conversationId}:files`} conversationId={conversation.conversationId} accountId={conversation.account.accountId} readOnly={readOnly} onJump={onJump} initialBucket="files" />
        </>}
        <ZaloInfoSection title="Tag CRM">
          {tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag.id}
                  className="rounded-full px-2.5 py-1 text-[10px] font-semibold text-white"
                  style={{ backgroundColor: tag.color }}
                >
                  {tag.name}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-[#71819A] dark:text-slate-400">Chưa có tag CRM.</p>
          )}
        </ZaloInfoSection>
      </div>
    </ZaloContextPanel>
  );
}

function safeUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Fields that mark a JSON blob as Zalo's shared-contact payload. */
const CONTACT_PAYLOAD_KEYS = ["phone", "qrCodeUrl", "gUid", "contactUid", "userId"] as const;

/** A shared Zalo contact, normalized out of whatever shape the payload had. */
type ZaloContactCard = {
  /** Null when the payload carried no name at all — only a phone/QR. */
  name: string | null;
  /** The message text is fully accounted for by this card — don't print it. */
  consumedText: boolean;
  phone: string | null;
  avatarUrl: string | null;
  qrCodeUrl: string | null;
  userId: string | null;
};

/** Parses a JSON object out of a string field; anything else gives null. */
function parseJsonObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object") return value as Record<string, unknown>;
  if (typeof value !== "string" || !/^\s*\{/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Flattens a contact attachment. Zalo nests the contact's own fields as a
 * JSON string, but which field holds it varies by connector version —
 * `params` on some, `description` or `content` on others — so any field
 * carrying a JSON object is merged in and dropped as a field of its own.
 * That keeps the raw JSON from ever being mistaken for a name or a title.
 */
function contactFields(attachment: ZaloAttachment): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  const nested: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attachment as Record<string, unknown>)) {
    const parsed = typeof value === "string" || key === "params" ? parseJsonObject(value) : null;
    if (parsed) Object.assign(nested, parsed);
    else flat[key] = value;
  }
  return { ...flat, ...nested };
}

/** Groups a Vietnamese mobile number as Zalo itself shows it: 0968 497 591. */
function formatPhoneNumber(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  const local = digits.startsWith("+84") ? `0${digits.slice(3)}` : digits;
  if (/^0\d{9}$/.test(local)) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  return phone.trim();
}

/**
 * Recognizes a shared-contact message and pulls out what a card needs. The
 * payload can be as bare as `{ phone, qrCodeUrl, gUid }` with the contact's
 * name only in the message text, so the text is used as the name when the
 * attachment carries none — and `readableMessageText` then drops it rather
 * than printing the name twice, above a card that already says it.
 */
function zaloContactCard(
  message: Pick<ZaloMessage, "message" | "messageType" | "attachment">,
): ZaloContactCard | null {
  const attachment = message.attachment;
  // The connector also puts the contact in the message *text*: either the
  // bare `{"phone":…,"qrCodeUrl":…,"gUid":…}` payload on its own, or the
  // contact's name followed by that payload. Read it either way, so the JSON
  // becomes a card instead of leaking into the bubble.
  const text = message.message?.trim() ?? "";
  const brace = text.indexOf("{");
  const embedded = brace >= 0 ? parseJsonObject(text.slice(brace)) : null;
  const fromText =
    embedded &&
    CONTACT_PAYLOAD_KEYS.some((key) => typeof embedded[key] === "string" || typeof embedded[key] === "number")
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
  // `chat.recommended` also carries non-contact recommendations (a page, a
  // link); only `recommened.user` — Zalo's own spelling — is a person.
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
  // Never let a leftover payload stand in as the contact's name.
  const name = rawName && !rawName.startsWith("{") ? rawName : null;

  return {
    name,
    consumedText: Boolean(fromText) || (name !== null && name === text),
    phone,
    avatarUrl: safeUrl(read("avatar") ?? read("avatarUrl") ?? read("thumb") ?? read("thumbnailUrl") ?? undefined),
    qrCodeUrl,
    userId,
  };
}

const HTTP_URL_PATTERN = /https?:\/\/[^\s<>"')]+/gi;

function messageLinks(value?: string | null) {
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

function MessageLinkPreview({ url, isFromSelf }: { url: string; isFromSelf: boolean }) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`mt-2 flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition hover:-translate-y-0.5 ${
        isFromSelf
          ? "border-white/25 bg-white/12 text-white hover:bg-white/18"
          : "border-[#DCE4F0] bg-[#F7F9FC] text-[#263956] hover:border-[#B9D2FF] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      }`}
    >
      <LinkIcon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold">{host}</span>
        <span className="block truncate text-[10px] opacity-70">{url}</span>
      </span>
    </a>
  );
}

function formatBytes(size?: number) {
  if (!size || size <= 0) return null;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function StickerMedia({ attachment }: { attachment: ZaloAttachment }) {
  const animatedUrl = safeUrl(attachment.url ?? attachment.stickerUrl);
  const spriteUrl = safeUrl(attachment.stickerSpriteUrl);
  const [source, setSource] = useState(animatedUrl ?? spriteUrl);
  const frameCount = Math.max(1, Math.floor(attachment.totalFrames ?? 1));

  if (!source) {
    return <span className="mt-1 block text-[12px] opacity-70">[Sticker]</span>;
  }

  if (source === spriteUrl && frameCount > 1) {
    const duration = Math.min(12_000, Math.max(500, attachment.duration ?? frameCount * 100));
    const aspectRatio =
      attachment.width && attachment.height ? `${attachment.width} / ${attachment.height}` : "1 / 1";
    return (
      <span
        role="img"
        aria-label="Sticker Zalo động"
        className="mt-1 block w-40 max-w-full bg-contain bg-left bg-no-repeat [animation-name:zalo-sticker-sprite] [animation-iteration-count:infinite]"
        style={{
          aspectRatio,
          backgroundImage: `url("${source.replaceAll('"', "%22")}")`,
          backgroundSize: `${frameCount * 100}% 100%`,
          animationDuration: `${duration}ms`,
          animationTimingFunction: `steps(${Math.max(1, frameCount - 1)}, end)`,
        }}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Zalo sticker CDN URL is dynamic
    <img
      src={source}
      alt="Sticker Zalo"
      referrerPolicy="no-referrer"
      onError={() => {
        if (spriteUrl && source !== spriteUrl) setSource(spriteUrl);
        else setSource(null);
      }}
      className="mt-1 h-auto max-h-40 w-auto max-w-40 object-contain"
    />
  );
}

/**
 * A shared contact rendered as a card instead of a nameless file row: the
 * contact's avatar (or initial), their name, a tappable phone number with a
 * copy button, and their Zalo QR when one came with the payload.
 */
function ZaloContactCardView({
  card,
  onMessageContact,
  busy,
}: {
  card: ZaloContactCard;
  onMessageContact: ((card: ZaloContactCard) => void) | null;
  busy: boolean;
}) {
  const [copied, setCopied] = useState(false);
  // A Zalo CDN url can 403 once its token expires — fall back to the initial
  // rather than leaving a broken image in the card.
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [qrBroken, setQrBroken] = useState(false);
  const title = card.name ?? "Danh thiếp Zalo";
  const initial = /\p{L}/u.test(title.charAt(0)) ? title.charAt(0).toUpperCase() : "Z";

  return (
    <span className="mt-2 flex min-w-52 max-w-80 items-start gap-3 rounded-xl border border-current/15 bg-current/5 p-3">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2.5">
          {card.avatarUrl && !avatarBroken ? (
            // eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown
            <img
              src={card.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setAvatarBroken(true)}
              className="h-9 w-9 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-current/20 bg-current/10 text-sm font-semibold">
              {initial}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[13px] font-semibold">{title}</strong>
            <span className="block text-[11px] opacity-70">Danh thiếp Zalo</span>
          </span>
        </span>

        {card.phone && (
          <a
            href={`tel:${card.phone.replace(/[^\d+]/g, "")}`}
            className="mt-2 block text-xs font-medium hover:underline"
          >
            {formatPhoneNumber(card.phone)}
          </a>
        )}

        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          {onMessageContact && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onMessageContact(card)}
              className="rounded-md bg-current/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-current/25 disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? "Đang mở…" : "Nhắn tin"}
            </button>
          )}
          {card.phone && (
            <button
              type="button"
              className="rounded-md border border-current/20 px-2.5 py-1 text-[11px] hover:bg-current/10"
              onClick={() => {
                navigator.clipboard
                  .writeText(card.phone!)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
            >
              {copied ? "Đã sao chép" : "Sao chép số"}
            </button>
          )}
        </span>
      </span>

      {card.qrCodeUrl && !qrBroken && (
        <a
          href={card.qrCodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Mở mã QR Zalo"
          className="shrink-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown */}
          <img
            src={card.qrCodeUrl}
            alt="Mã QR Zalo"
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setQrBroken(true)}
            className="h-20 w-20 rounded-lg bg-white object-contain p-1"
          />
        </a>
      )}
    </span>
  );
}

function MessageAttachment({
  attachment,
  messageType,
  messageId,
  readOnly,
  contactCard,
  onMessageContact,
  messagingContact,
}: {
  attachment: ZaloAttachment | null;
  messageType: string | null;
  messageId: string;
  readOnly: boolean;
  contactCard: ZaloContactCard | null;
  onMessageContact: ((card: ZaloContactCard) => void) | null;
  messagingContact: boolean;
}) {
  if (contactCard)
    return (
      <ZaloContactCardView
        card={contactCard}
        onMessageContact={readOnly ? null : onMessageContact}
        busy={messagingContact}
      />
    );
  if (!attachment) return null;

  if (messageType === "chat.sticker") {
    return <StickerMedia attachment={attachment} />;
  }

  const href = safeUrl(attachment.href ?? attachment.fileUrl ?? attachment.hdUrl ?? attachment.photoUrl ?? attachment.url);
  const thumb = safeUrl(attachment.thumb ?? attachment.thumbnailUrl);
  const name = attachment.fileName || attachment.filename || attachment.title || "Tệp đính kèm";
  const size = formatBytes(attachment.size ?? attachment.fileSize);
  const mime = attachment.contentType ?? attachment.mimeType;
  // Zalo also sends a rendered thumbnail for documents. That picture is not
  // the file, so a document keeps its card — with Mở and Tải xuống — rather
  // than being shown as an unopenable image.
  const isDocument = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|zip|rar|7z|apk)$/i.test(name);
  const preview = isDocument
    ? null
    : thumb ?? (mime?.startsWith("image/") || messageType === "chat.photo" ? href : null);
  const isVideo =
    Boolean(href) &&
    (mime?.startsWith("video/") || messageType === "chat.video");

  if (attachment.pendingUpload) return <ZaloFileCard filename={name} size={size} messageId={messageId} confirmed={false} readOnly={readOnly} />;

  if (isVideo && href) {
    return (
      <span className="mt-1 block overflow-hidden rounded-xl bg-black">
        <video
          src={href}
          poster={thumb ?? undefined}
          controls
          preload="metadata"
          playsInline
          className="max-h-[360px] w-auto max-w-full"
        >
          Trình duyệt không phát được video này.
        </video>
      </span>
    );
  }

  if (preview) {
    const image = (
      // eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown
      <img
        src={preview}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        className="max-h-[320px] w-auto max-w-full rounded-xl object-cover"
      />
    );
    return (
      <span className="mt-1 block">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" aria-label={name || "Xem ảnh đính kèm"}>
            {image}
          </a>
        ) : (
          image
        )}
      </span>
    );
  }

  return <ZaloFileCard filename={name} size={size} href={href} messageId={messageId} confirmed={Boolean(href)} readOnly={readOnly} />;
}

/**
 * A `chat.undo` record replayed from history isn't a message of its own —
 * it's Zalo telling us the message with `attachment.globalMsgId` was
 * recalled. The backend already folds a live undo into `undoneAt`, but a
 * replayed one can reach us before (or without) that happening, so the FE
 * also resolves it here: fold it into the target's `undoneAt` and drop the
 * record itself instead of rendering it as a file download.
 */
function resolveUndoRecords(messages: ZaloMessage[]): ZaloMessage[] {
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

/**
 * Folds a fresh "latest 20" fetch into a thread the user has already
 * scrolled up on, instead of the fresh fetch discarding everything older
 * than its own first page.
 */
function mergeMessages(previous: ZaloMessage[], incoming: ZaloMessage[]): ZaloMessage[] {
  return resolveUndoRecords(mergeZaloMessagePages(previous, incoming));
}

/**
 * The org-admin "view a member's inbox" endpoints are served by the exact
 * same `mapConversation`/`mapMessage` methods as the owner's own inbox
 * (`ZaloInboxQueryService`) — just scoped to a different userId — so the
 * JSON shape already matches `ZaloConversation`/`ZaloMessage` field for
 * field. This only fills in `pinnedAt` default and satisfies TypeScript.
 */
function toZaloConversation(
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

export function ZaloInboxDashboard() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const viewportRef = useRef<HTMLElement>(null);
  useChatViewport(viewportRef);
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState<ZaloAccount[]>([]);
  const [conversations, setConversations] = useState<ZaloConversation[]>([]);
  // How many conversation pages are already loaded — paged the same way as
  // older-message history, but scrolling toward the bottom instead of the top.
  const conversationListRef = useRef<HTMLDivElement>(null);
  const conversationsOffsetRef = useRef(0);
  const loadingMoreConversationsRef = useRef(false);
  const [conversationsHasMore, setConversationsHasMore] = useState(true);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);
  // "Chưa đọc" / "Quan trọng" fetch their own complete filtered list instead
  // of paging — see `loadFilteredConversations`.
  const [filterFetchLoading, setFilterFetchLoading] = useState(false);
  const [accountFilter, setAccountFilter] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterValue>("all");
  const [importantIds, setImportantIds] = useState<Set<string>>(new Set());
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());
  const [newArrivalCount, setNewArrivalCount] = useState(0);
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [datePreset, setDatePreset] = useState<DateFilterPreset>("all");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const filterMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  useDismiss(filterMenuOpen, setFilterMenuOpen, filterMenuRef, filterMenuButtonRef);
  // Seeded from ?conversation=... so an open thread survives a reload and can
  // be shared as a link; kept as the source of truth afterwards (the effect
  // below writes the URL, never reads it back).
  const [selectedId, setSelectedId] = useState<string | null>(
    () => searchParams.get(CONVERSATION_PARAM),
  );
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftMentions, setDraftMentions] = useState<ZaloMention[]>([]);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const sendInFlightRef = useRef(false);
  const [phaseA, setPhaseA] = useState<PhaseACapabilities | null>(null);
  const [phaseAError, setPhaseAError] = useState<string | null>(null);
  const [pinsVersion, setPinsVersion] = useState(0);
  const [pinsState, setPinsState] = useState<{ conversationId: string; ids: string[] }>({ conversationId: "", ids: [] });
  const [phaseANotice, setPhaseANotice] = useState<string | null>(null);
  const [fileQueues, setFileQueues] = useState<Record<string, QueuedZaloFile[]>>({});
  const [fileSendingConversationId, setFileSendingConversationId] = useState<string | null>(null);
  const fileSendLock = useRef(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [reactionDetailsFor, setReactionDetailsFor] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{ conversationId: string; message: ZaloMessage } | null>(null);
  const [quoteJumpingId, setQuoteJumpingId] = useState<string | null>(null);
  const [messageSelection, setMessageSelection] = useState<{ conversationId: string; ids: string[] } | null>(null);
  const [batchAction, setBatchAction] = useState<{ conversationId: string; type: "forward" | "ONLY_ME"; messages: ZaloMessage[] } | null>(null);
  const sendAttemptRef = useRef<{ key: string; attachment: File | null; requestId: string } | null>(null);
  const replyAttemptRef = useRef<{ key: string; requestId: string } | null>(null);
  const reactionAttemptRef = useRef<{ key: string; requestId: string } | null>(null);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [contactSearchOpen, setContactSearchOpen] = useState(false);
  const [contactSearchAccountId, setContactSearchAccountId] = useState<string | null>(null);
  const [contactSearchPhone, setContactSearchPhone] = useState("");
  const [contactSearching, setContactSearching] = useState(false);
  /** A contact card's "Nhắn tin" is resolving the person's thread. */
  const [messagingContact, setMessagingContact] = useState(false);
  const [contactSearchError, setContactSearchError] = useState<string | null>(null);
  const [contactSearchResult, setContactSearchResult] = useState<ZaloContactSearchResult | null>(
    null,
  );
  /** The phone-search dialog is materialising a chat with the person found. */
  const [openingDirectChat, setOpeningDirectChat] = useState(false);
  const [friendRequestMessage, setFriendRequestMessage] = useState("");
  const [sendingFriendRequest, setSendingFriendRequest] = useState(false);
  const [friendRequestFeedback, setFriendRequestFeedback] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reconnectingAccountId, setReconnectingAccountId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [lastRealtimeLatencyMs, setLastRealtimeLatencyMs] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  // Below `lg` the list and the chat are separate full-screen views, same
  // pattern as the Facebook inbox — picking a thread switches to "chat" and
  // the header's back button switches back.
  const [mobileView, setMobileView] = useState<"list" | "chat">(
    () => searchParams.get(CONVERSATION_PARAM) ? "chat" : "list",
  );
  /** The backend has no Zalo inbox routes yet — it needs a rebuild. */
  const [accountsUnavailable, setAccountsUnavailable] = useState(false);
  const [conversationsUnavailable, setConversationsUnavailable] = useState(false);
  const [exhaustedThreads, setExhaustedThreads] = useState<Set<string>>(new Set());
  const [tags, setTags] = useState<ZaloTag[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  /** Id of the tag whose color-swatch popover is open, if any. */
  const [colorPickerTagId, setColorPickerTagId] = useState<string | null>(null);
  const colorPickerAnchorRef = useRef<HTMLElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [toolsConversationId, setToolsConversationId] = useState<string | null>(null);
  const [toolsTab, setToolsTab] = useState<ZaloToolTab | "home">("home");
  const searchJumpRef = useRef<{ conversationId: string; messageId: string } | null>(null);
  const [profileState, setProfileState] = useState<{
    conversationId: string;
    data: ZaloConversationProfile;
  } | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [senderTarget, setSenderTarget] = useState<SenderTarget | null>(null);
  const [senderResult, setSenderResult] = useState<{
    key: string; data: ContactProfile | null; error: string | null;
  } | null>(null);
  const [membersResult, setMembersResult] = useState<GroupMembersResponse | null>(null);
  const [membersPendingId, setMembersPendingId] = useState<string | null>(null);

  // Keep the two route results independent so a faster successful request
  // cannot overwrite an unavailable result from the other endpoint.
  const inboxUnavailable = accountsUnavailable || conversationsUnavailable;

  /**
   * An org admin can inspect one or more other members' Zalo inboxes, even
   * when the admin has no nick of their own — an empty array means "my own
   * inbox". Backed by the `/organizations/:id/members/:userId/zalo/...`
   * routes, which cover send/react/undo/pin/tags but not every action (see
   * the `isViewingOthers` checks below for what's still off-limits).
   */
  const { activeOrg: org } = useOrganization();
  const [viewAsUserIds, setViewAsUserIds] = useState<string[]>([]);
  const isViewingOthers = viewAsUserIds.length > 0;

  // When the routes are missing we cannot know whether the user has a nick,
  // so skip the "connect Zalo" takeover — it would be advice that fixes
  // nothing — and let the normal empty inbox render under the banner.
  // Also skipped while viewing other members' inboxes: the admin's own
  // (lack of) nicks is irrelevant there.
  const initialInboxLoading =
    conversationsLoading || (!isViewingOthers && accountsLoading);

  useEffect(() => {
    if (isViewingOthers) return;
    const controller = new AbortController();
    apiFetch<{ phaseA: PhaseACapabilities; features?: Pick<PhaseACapabilities, "reply" | "reaction">; phaseC2?: Pick<PhaseACapabilities, "reminders"> }>("inbox/zalo/capabilities", { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { setPhaseA(result.phaseA ? { ...result.phaseA, ...result.features, ...result.phaseC2 } : null); setPhaseAError(result.phaseA ? null : "Backend chưa công bố khả năng thao tác tin nhắn."); } })
      .catch(() => { if (!controller.signal.aborted) { setPhaseA(null); setPhaseAError("Không tải được khả năng Phase A. Thao tác tin nhắn tạm thời không khả dụng."); } });
    return () => controller.abort();
  }, [isViewingOthers]);

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const tagBarRef = useRef<HTMLDivElement | null>(null);
  const conversationsRef = useRef<ZaloConversation[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const loadingOlderRef = useRef(false);
  const backfillCursorRef = useRef<Map<string, string | null>>(new Map());
  const loadOlderMessagesRef = useRef<(conversation: ZaloConversation) => void>(() => undefined);
  const realtimeRefreshTimerRef = useRef<number | null>(null);
  const pendingRealtimeRefreshesRef = useRef<Map<string, string | undefined>>(new Map());
  const needsFullRealtimeRefreshRef = useRef(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate per-browser flags after mount
    setImportantIds(readStoredIds(IMPORTANT_STORAGE_KEY));
    setResolvedIds(readStoredIds(RESOLVED_STORAGE_KEY));
  }, []);

  const toggleImportant = useCallback((conversationId: string) => {
    setImportantIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(IMPORTANT_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const toggleResolved = useCallback((conversationId: string) => {
    setResolvedIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(RESOLVED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (!moreMenuRef.current?.contains(event.target as Node)) setMoreMenuOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreMenuOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreMenuOpen]);

  useEffect(() => {
    if (!colorPickerTagId) return;
    function handlePointerDown(event: MouseEvent) {
      if (!tagBarRef.current?.contains(event.target as Node)) setColorPickerTagId(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setColorPickerTagId(null);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [colorPickerTagId]);

  const clearAttachment = useCallback(() => {
    setAttachment(null);
  }, []);

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  }, []);

  const attachmentPreview = useImagePreview(attachment);

  /** Accepts an attachment from either the file picker or a clipboard paste. */
  const acceptAttachment = useCallback((file: File) => {
    const maxBytes = phaseA?.multiFileSend?.maxFileBytes ?? MAX_ATTACHMENT_BYTES;
    if (file.size > maxBytes) {
      setSendError(`Tệp vượt giới hạn gửi hiện tại: ${formatBytes(maxBytes) ?? `${maxBytes} B`}.`);
      return false;
    }
    setSendError(null);
    setAttachment(file);
    return true;
  }, [phaseA?.multiFileSend?.maxFileBytes]);

  usePasteImage(Boolean(selectedId) && !sending, acceptAttachment);

  const loadAccounts = useCallback(
    async (signal?: AbortSignal) => {
      // Viewing other members' inboxes: those nicks aren't ours to list, and
      // the per-nick filter bar/sync button make no sense here.
      if (isViewingOthers) {
        setAccounts([]);
        setAccountsError(null);
        setAccountsUnavailable(false);
        setAccountsLoading(false);
        return;
      }
      setAccountsLoading(true);
      setAccountsError(null);
      try {
        const result = await apiFetch<{
          accounts?: ZaloAccount[];
          inboxUnavailable?: boolean;
        }>("/api/zalo/inbox/accounts", { signal });
        if (signal?.aborted) return;
        const incomingAccounts = result.accounts ?? [];
        setAccounts(incomingAccounts);
        setAccountsUnavailable(Boolean(result.inboxUnavailable));
        setAccountFilter((current) =>
          current &&
          !incomingAccounts.some((account) => account.accountId === current && account.connected)
            ? null
            : current,
        );
      } catch (caughtError) {
        if (signal?.aborted) return;
        setAccountsUnavailable(false);
        setAccountsError(
          caughtError instanceof Error
            ? caughtError.message
            : "Không lấy được danh sách tài khoản Zalo.",
        );
      } finally {
        if (!signal?.aborted) setAccountsLoading(false);
      }
    },
    [isViewingOthers],
  );

  /**
   * Query params shared by every paginated/filtered conversations fetch
   * (`loadConversations`, `loadMoreConversations`, the "Chưa đọc" branch of
   * `loadFilteredConversations`): nick, tag and date-range narrow the
   * backend query itself so a page actually fills with matching rows
   * instead of the client having to filter a mostly-irrelevant page.
   * `resolveDateFilterRange` is called directly (not the memoized
   * `dateFilterRange` declared later) so this can sit above it.
   */
  const buildConversationFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (accountFilter) params.set("accountId", accountFilter);
    for (const tagId of tagFilters) params.append("tagIds", tagId);
    const { from, to } = resolveDateFilterRange(datePreset, customDateFrom, customDateTo);
    if (from) params.set("dateFrom", from.toISOString());
    if (to) params.set("dateTo", to.toISOString());
    return params;
  }, [accountFilter, customDateFrom, customDateTo, datePreset, tagFilters]);

  const loadConversations = useCallback(
    async (options?: { signal?: AbortSignal; silent?: boolean }) => {
      if (!options?.silent) {
        setConversationsLoading(true);
        setConversationsError(null);
      } else {
        setRefreshing(true);
      }

      try {
        let incoming: ZaloConversation[];
        if (isViewingOthers && org) {
          const results = await Promise.all(
            viewAsUserIds.map((userId) =>
              listMemberZaloConversations(org.organization.id, userId).then((result) =>
                result.conversations.map((conversation) =>
                  toZaloConversation(conversation, userId),
                ),
              ),
            ),
          );
          incoming = results.flat();
          setConversationsUnavailable(false);
          // Not paginated: each member's inbox is fetched in full above.
          if (!options?.silent) setConversationsHasMore(false);
        } else {
          // Always the first page — a background poll re-checking what's
          // newest, or a full re-scope (mount, account/tag/date filter
          // change). Later pages are fetched only by `loadMoreConversations`,
          // on scroll.
          const params = buildConversationFilterParams();
          params.set("limit", String(CONVERSATIONS_PAGE_SIZE));
          params.set("offset", "0");
          const result = await fetchZaloConversations<{
            conversations?: ZaloConversation[];
            hasMore?: boolean;
          }>(params, options?.signal);
          if (options?.signal?.aborted) return;
          setConversationsUnavailable(Boolean(result.inboxUnavailable));
          incoming = (result.conversations ?? []).map(normalizeConversationConnection);
          if (!options?.silent) {
            conversationsOffsetRef.current = incoming.length;
            setConversationsHasMore(Boolean(result.hasMore));
          }
        }
        setConversations((previous) => {
          const previousById = new Map(previous.map((item) => [item.conversationId, item]));
          if (options?.silent && previous.length > 0) {
            // A conversation id this client has never seen before — someone
            // genuinely new writing in, not just a new message on an
            // existing thread (that already shows via unreadCount).
            const arrived = incoming.filter((item) => !previousById.has(item.conversationId)).length;
            if (arrived > 0) setNewArrivalCount((count) => count + arrived);
          }
          const merged = incoming.map((item) => {
            const existing = previousById.get(item.conversationId);
            return {
              ...item,
              // Keep locally loaded older messages for whichever thread is open.
              messages: mergeMessages(existing?.messages ?? [], item.messages),
            };
          });
          // A silent background refresh (periodic poll, or the reload after a
          // sync) that comes back empty — a dropped request, a nick that was
          // momentarily offline — must not wipe out data already on screen.
          // A non-silent load (first mount, or switching the account filter)
          // is an intentional full re-scope, so it replaces as-is.
          if (options?.silent) {
            const incomingIds = new Set(incoming.map((item) => item.conversationId));
            for (const item of previous) {
              if (!incomingIds.has(item.conversationId)) merged.push(item);
            }
          }
          return sortConversations(merged);
        });
        setConversationsError(null);
      } catch (caughtError) {
        if (options?.signal?.aborted) return;
        setConversationsUnavailable(false);
        setConversationsError(
          caughtError instanceof Error
            ? caughtError.message
            : "Không lấy được danh sách hội thoại Zalo.",
        );
      } finally {
        if (!options?.signal?.aborted) {
          setConversationsLoading(false);
          setRefreshing(false);
        }
      }
    },
    [buildConversationFilterParams, isViewingOthers, org, viewAsUserIds],
  );

  /**
   * Appends the next page of conversations once the list is scrolled near
   * its bottom. Only for the "Tất cả" tab — "Chưa đọc" and "Quan trọng" fetch
   * their own (already complete) filtered list instead, see
   * `loadFilteredConversations` below. Also unused for the "viewing others"
   * tab — each member's inbox is small enough to fetch in full (see
   * `loadConversations` above).
   */
  const loadMoreConversations = useCallback(async () => {
    if (filter !== "all" || isViewingOthers || !conversationsHasMore || loadingMoreConversationsRef.current) {
      return;
    }
    loadingMoreConversationsRef.current = true;
    setLoadingMoreConversations(true);
    try {
      const params = buildConversationFilterParams();
      params.set("limit", String(CONVERSATIONS_PAGE_SIZE));
      params.set("offset", String(conversationsOffsetRef.current));
      const result = await fetchZaloConversations<{
        conversations?: ZaloConversation[];
        hasMore?: boolean;
      }>(params);
      const incoming = (result.conversations ?? []).map(normalizeConversationConnection);
      conversationsOffsetRef.current += incoming.length;
      setConversationsHasMore(Boolean(result.hasMore));
      if (incoming.length > 0) {
        setConversations((previous) => {
          const existingIds = new Set(previous.map((item) => item.conversationId));
          const additions = incoming.filter((item) => !existingIds.has(item.conversationId));
          return additions.length > 0 ? sortConversations([...previous, ...additions]) : previous;
        });
      }
    } catch (caughtError) {
      setInboxError(
        caughtError instanceof Error ? caughtError.message : "Không tải thêm được hội thoại Zalo.",
      );
    } finally {
      loadingMoreConversationsRef.current = false;
      setLoadingMoreConversations(false);
    }
  }, [buildConversationFilterParams, conversationsHasMore, filter, isViewingOthers]);

  const handleConversationListScroll = useCallback(() => {
    if (filter !== "all") return;
    const container = conversationListRef.current;
    if (!container || loadingMoreConversationsRef.current || !conversationsHasMore) return;
    const distanceToBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceToBottom > CONVERSATION_LIST_SCROLL_THRESHOLD) return;
    void loadMoreConversations();
  }, [conversationsHasMore, filter, loadMoreConversations]);

  /**
   * "Chưa đọc" and "Quan trọng" don't page through the main feed — they ask
   * for their own complete match set instead, so switching tabs never
   * silently downloads the whole inbox the way scrolling the unfiltered
   * "Tất cả" tab to the bottom eventually would.
   *
   * "Chưa đọc" has a real backend filter (`unreadOnly`, see
   * `ZaloInboxQueryService.listConversations`). "Quan trọng" has no backend
   * concept at all — `importantIds` is local-only (see `IMPORTANT_STORAGE_KEY`
   * below) — so instead this fetches, one by one, only the starred
   * conversations this client doesn't already have loaded.
   */
  const loadFilteredConversations = useCallback(
    async (activeFilter: FilterValue) => {
      if (activeFilter === "all" || isViewingOthers) return;
      setFilterFetchLoading(true);
      setInboxError(null);
      try {
        if (activeFilter === "unread") {
          const params = buildConversationFilterParams();
          params.set("unreadOnly", "true");
          const result = await fetchZaloConversations<{ conversations?: ZaloConversation[] }>(params);
          const incoming = (result.conversations ?? []).map(normalizeConversationConnection);
          setConversations((previous) => {
            const previousById = new Map(previous.map((item) => [item.conversationId, item]));
            const merged = incoming.map((item) => ({
              ...item,
              messages: mergeMessages(previousById.get(item.conversationId)?.messages ?? [], item.messages),
            }));
            const incomingIds = new Set(incoming.map((item) => item.conversationId));
            for (const item of previous) {
              if (!incomingIds.has(item.conversationId)) merged.push(item);
            }
            return sortConversations(merged);
          });
        } else {
          const missingIds = [...importantIds].filter(
            (id) => !conversationsRef.current.some((item) => item.conversationId === id),
          );
          if (missingIds.length > 0) {
            const fetched = await Promise.all(
              missingIds.map((id) =>
                apiFetch<ZaloConversation>(`inbox/zalo/conversations/${encodeURIComponent(id)}`)
                  .then(normalizeConversationConnection)
                  .catch(() => null),
              ),
            );
            const additions = fetched.filter((item): item is ZaloConversation => item !== null);
            if (additions.length > 0) {
              setConversations((previous) => {
                const existingIds = new Set(previous.map((item) => item.conversationId));
                const next = additions.filter((item) => !existingIds.has(item.conversationId));
                return next.length > 0 ? sortConversations([...previous, ...next]) : previous;
              });
            }
          }
        }
      } catch (caughtError) {
        setInboxError(
          caughtError instanceof Error ? caughtError.message : "Không tải được danh sách đã lọc.",
        );
      } finally {
        setFilterFetchLoading(false);
      }
    },
    [buildConversationFilterParams, importantIds, isViewingOthers],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadFilteredConversations(filter);
  }, [filter, loadFilteredConversations]);

  const refreshConversation = useCallback(
    async (conversationId: string, persistedAt?: string, outsideAccountFilter = false) => {
      const raw = await apiFetch<ZaloConversation>(
        `inbox/zalo/conversations/${encodeURIComponent(conversationId)}`,
        { signal: AbortSignal.timeout(12_000) },
      );
      const incoming = normalizeConversationConnection(raw);
      if (!outsideAccountFilter && accountFilter && incoming.account.accountId !== accountFilter) {
        return incoming;
      }

      setConversations((previous) => {
        const index = previous.findIndex((item) => item.conversationId === conversationId);
        const existing = index >= 0 ? previous[index] : undefined;
        // A realtime event about a thread we've never seen — someone
        // genuinely new writing in for the first time this session.
        if (index < 0 && previous.length > 0) {
          setNewArrivalCount((count) => count + 1);
        }
        const merged: ZaloConversation = {
          ...incoming,
          viewedAsUserId: existing?.viewedAsUserId,
          messages: mergeMessages(existing?.messages ?? [], incoming.messages),
        };
        const next =
          index >= 0
            ? previous.map((item, itemIndex) => (itemIndex === index ? merged : item))
            : [...previous, merged];
        return sortConversations(next);
      });

      if (persistedAt) {
        const persistedTime = Date.parse(persistedAt);
        if (Number.isFinite(persistedTime)) {
          setLastRealtimeLatencyMs(Math.max(0, Date.now() - persistedTime));
        }
      }
      return incoming;
    },
    [accountFilter],
  );

  const queueRealtimeRefresh = useCallback(
    (conversationId?: string, persistedAt?: string) => {
      if (conversationId) {
        pendingRealtimeRefreshesRef.current.set(conversationId, persistedAt);
      } else {
        needsFullRealtimeRefreshRef.current = true;
      }
      if (realtimeRefreshTimerRef.current !== null) return;

      realtimeRefreshTimerRef.current = window.setTimeout(() => {
        realtimeRefreshTimerRef.current = null;
        const pending = Array.from(pendingRealtimeRefreshesRef.current.entries());
        pendingRealtimeRefreshesRef.current.clear();
        const needsFullRefresh = needsFullRealtimeRefreshRef.current;
        needsFullRealtimeRefreshRef.current = false;

        void Promise.allSettled(
          pending.map(([id, eventPersistedAt]) => refreshConversation(id, eventPersistedAt)),
        ).then((results) => {
          if (needsFullRefresh || results.some((result) => result.status === "rejected")) {
            void loadConversations({ silent: true });
          }
        });
      }, REALTIME_REFRESH_DEBOUNCE_MS);
    },
    [loadConversations, refreshConversation],
  );

  /**
   * Pulls group history and thread names down from Zalo. Scoped to the nick
   * currently filtered, or every connected nick when the filter is "Mọi nick".
   */
  const handleSync = useCallback(async () => {
    if (syncing || isViewingOthers) return;

    setSyncing(true);
    setInboxError(null);
    setSyncSummary(null);
    try {
      const response = await apiFetch<ZaloSyncResponse>("/api/zalo/inbox/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountFilter ? { accountId: accountFilter } : {}),
      });

      const results = response.results ?? [];
      const totals = results.reduce(
        (sum, result) => ({
          groups: sum.groups + result.groupsSynced,
          threads: sum.threads + result.threadsDiscovered,
          messages: sum.messages + result.messagesSynced,
          profiles: sum.profiles + result.profilesRefreshed,
          failures: sum.failures + result.failures.length,
        }),
        {
          groups: 0,
          threads: 0,
          messages: 0,
          profiles: 0,
          failures: 0,
        },
      );

      const parts = [
        `${totals.messages} tin nhắn mới`,
        `${totals.threads} hội thoại`,
        `${totals.groups} nhóm`,
      ];
      if (totals.profiles > 0) parts.push(`${totals.profiles} tên hội thoại`);
      if (totals.failures > 0) parts.push(`${totals.failures} nhóm lỗi`);
      if ((response.skipped ?? []).length > 0) {
        parts.push(`${response.skipped!.length} nick chưa kết nối bị bỏ qua`);
      }
      // Surface the actual reason instead of just a count — otherwise every
      // "nhóm lỗi" looks the same even though the cause (rate limit, phiên
      // hết hạn, v.v.) could be very different each time.
      const firstFailure = results
        .flatMap((result) => result.failures)
        .find((failure) => failure.message);
      setSyncSummary(
        firstFailure
          ? `Đã đồng bộ ${parts.join(", ")}. Lỗi: ${firstFailure.message}`
          : `Đã đồng bộ ${parts.join(", ")}.`,
      );

      await Promise.all([loadAccounts(), loadConversations({ silent: true })]);
    } catch (caughtError) {
      setInboxError(
        caughtError instanceof Error ? caughtError.message : "Không đồng bộ được tin nhắn Zalo.",
      );
    } finally {
      setSyncing(false);
    }
  }, [accountFilter, isViewingOthers, loadAccounts, loadConversations, syncing]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadAccounts(controller.signal);
    return () => controller.abort();
  }, [loadAccounts]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadConversations({ signal: controller.signal });
    return () => controller.abort();
  }, [loadConversations]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (isViewingOthers || inboxUnavailable) return;

    let stopped = false;
    let retryTimer: number | null = null;
    let retryDelay = 1_000;
    let controller: AbortController | null = null;

    const connect = async () => {
      controller = new AbortController();
      try {
        await consumeEventStream("inbox/zalo/stream", {
          signal: controller.signal,
          onOpen: () => {
            retryDelay = 1_000;
            setRealtimeConnected(true);
            // SSE has no replay: reconcile messages persisted during the gap.
            queueRealtimeRefresh();
          },
          onEvent: (event) => {
            if (!REALTIME_EVENT_TYPES.has(event.type as ZaloRealtimeEventType)) {
              return;
            }
            const payload = realtimePayload(event);
            const conversationId =
              payload.conversationId ??
              conversationsRef.current.find((item) => item.threadId === payload.threadId)
                ?.conversationId;

            // Make a recall visible immediately; the targeted refresh below
            // then reconciles its preview and the rest of the message record.
            if (event.type === "undo" && payload.messageId) {
              setConversations((previous) =>
                sortConversations(
                  previous.map((conversation) =>
                    conversation.conversationId === conversationId ||
                    conversation.threadId === payload.threadId
                      ? {
                          ...conversation,
                          lastMessage: "[Tin nhắn đã được thu hồi]",
                          messages: conversation.messages.map((message) =>
                            message.id === payload.messageId
                              ? {
                                  ...message,
                                  undoneAt: payload.undoneAt ?? new Date().toISOString(),
                                }
                              : message,
                          ),
                        }
                      : conversation,
                  ),
                ),
              );
            }

            queueRealtimeRefresh(conversationId, payload.persistedAt);
          },
        });
        if (!stopped) throw new Error("SSE stream ended");
      } catch (error) {
        if (!stopped && !(error instanceof DOMException && error.name === "AbortError")) {
          // The polling effect below becomes active until this reconnects.
        }
      } finally {
        if (!stopped) {
          setRealtimeConnected(false);
          retryTimer = window.setTimeout(() => {
            retryDelay = Math.min(retryDelay * 2, 30_000);
            void connect();
          }, retryDelay);
        }
      }
    };

    void connect();
    return () => {
      stopped = true;
      controller?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (realtimeRefreshTimerRef.current !== null) {
        window.clearTimeout(realtimeRefreshTimerRef.current);
        realtimeRefreshTimerRef.current = null;
      }
      setRealtimeConnected(false);
    };
  }, [inboxUnavailable, isViewingOthers, queueRealtimeRefresh]);

  useEffect(() => {
    if (!syncSummary) return;
    const timeout = window.setTimeout(() => setSyncSummary(null), SYNC_SUMMARY_MS);
    return () => window.clearTimeout(timeout);
  }, [syncSummary]);

  const connectedAccounts = useMemo(
    () => accounts.filter((account) => account.connected),
    [accounts],
  );

  const activeFilterCount =
    (accountFilter ? 1 : 0) + tagFilters.length + (datePreset === "all" ? 0 : 1);

  const disconnectedAccounts = useMemo(
    () => accounts.filter((account) => !account.connected),
    [accounts],
  );

  /**
   * Freshest sync time across the nicks in scope. Read from the backend
   * rather than from the last sync response, so it survives a page reload.
   */
  const lastSyncedAt = useMemo(() => {
    const times = accounts
      .filter((account) => !accountFilter || account.accountId === accountFilter)
      .map((account) => account.lastSyncedAt)
      .filter((value): value is string => Boolean(value))
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value));
    return times.length > 0 ? new Date(Math.max(...times)) : null;
  }, [accountFilter, accounts]);

  // Every distinct tag currently in view, for the filter row — derived from
  // the conversations already loaded rather than a separate API call, so it
  // never drifts out of sync with what's actually on screen.
  const availableTags = useMemo(() => {
    const byId = new Map<string, ZaloTag>();
    for (const conversation of conversations) {
      for (const tag of conversation.tags) byId.set(tag.id, tag);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [conversations]);

  const dateFilterRange = useMemo(
    () => resolveDateFilterRange(datePreset, customDateFrom, customDateTo),
    [datePreset, customDateFrom, customDateTo],
  );

  const filteredConversations = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const { from: dateFrom, to: dateTo } = dateFilterRange;
    return conversations.filter((conversation) => {
      if (filter === "unread" && conversation.unreadCount === 0) return false;
      if (filter === "important" && !importantIds.has(conversation.conversationId)) return false;
      if (tagFilters.length > 0 && !conversation.tags.some((tag) => tagFilters.includes(tag.id))) {
        return false;
      }
      if (dateFrom || dateTo) {
        const lastAt = conversation.lastMessageAt ? new Date(conversation.lastMessageAt) : null;
        if (!lastAt) return false;
        if (dateFrom && lastAt < dateFrom) return false;
        if (dateTo && lastAt > dateTo) return false;
      }
      if (!needle) return true;
      return (
        conversationDisplayName(conversation).toLowerCase().includes(needle) ||
        (conversation.lastMessage ?? "").toLowerCase().includes(needle) ||
        (conversation.account.name ?? "").toLowerCase().includes(needle) ||
        conversation.tags.some((tag) => tag.name.toLowerCase().includes(needle))
      );
    });
  }, [conversations, dateFilterRange, filter, importantIds, query, tagFilters]);

  // Fills the viewport on first load (and after each appended page): if the
  // list doesn't scroll yet but more pages exist, there is no scroll event
  // to trigger `handleConversationListScroll`, so keep paging until either
  // the container is tall enough to scroll or the backend runs out.
  useEffect(() => {
    if (filter !== "all" || conversationsLoading || isViewingOthers || !conversationsHasMore) return;
    const container = conversationListRef.current;
    if (!container || loadingMoreConversationsRef.current) return;
    if (container.scrollHeight <= container.clientHeight + 1) {
      void loadMoreConversations();
    }
  }, [filteredConversations, conversationsLoading, conversationsHasMore, filter, isViewingOthers, loadMoreConversations]);

  const importantCount = useMemo(
    () => conversations.filter((conversation) => importantIds.has(conversation.conversationId)).length,
    [conversations, importantIds],
  );

  const selectedConversation = useMemo(
    () => conversations.find((conversation) => conversation.conversationId === selectedId) ?? null,
    [conversations, selectedId],
  );
  const selectingMessages = messageSelection?.conversationId === selectedConversation?.conversationId && Boolean(messageSelection);
  const selectedMessages = selectedConversation?.messages.filter(message => selectingMessages && messageSelection?.ids.includes(message.messageId) && !message.undoneAt && !message.pending) ?? [];
  const toggleMessageSelection = (messageId: string) => {
    if (!selectedConversation) return;
    const conversationId = selectedConversation.conversationId;
    setMessageSelection(current => {
      const ids = current?.conversationId === conversationId ? current.ids : [];
      return { conversationId, ids: ids.includes(messageId) ? ids.filter(id => id !== messageId) : [...ids, messageId] };
    });
  };
  const forwardDestinations = useMemo(() => conversations.filter((item) => !item.viewedAsUserId).map((item) => ({
    conversationId: item.conversationId, account: item.account,
    threadType: item.threadType, threadId: item.threadId, name: conversationDisplayName(item),
  })), [conversations]);

  // The contact-search tool only needs a yes/no "can I use this nick right
  // now", not the full status breakdown.
  const zaloToolConversations = useMemo(
    () =>
      conversations.map((conversation) => ({
        ...conversation,
        account: {
          ...conversation.account,
          connected: canAttemptSend(conversation.account.status),
        },
      })),
    [conversations],
  );

  const queueZaloFiles = useCallback((files: File[]) => {
    const conversation = selectedConversation;
    const limits = phaseA?.multiFileSend;
    if (!conversation || isViewingOthers || conversation.account.status !== "connected" || !limits?.supported) {
      setSendError("Gửi nhiều tệp chưa khả dụng hoặc nick Zalo đang offline."); return;
    }
    if (fileSendingConversationId === conversation.conversationId) return;
    const current = (fileQueues[conversation.conversationId] ?? []).filter((entry) => entry.status !== "success");
    const error = validateZaloUpload([...current.map((entry) => entry.file), ...files], limits);
    if (error) { setSendError(error); return; }
    setFileQueues((previous) => ({ ...previous, [conversation.conversationId]: [
      ...(previous[conversation.conversationId] ?? []).filter((entry) => entry.status !== "success"),
      ...files.map((file) => ({ id: crypto.randomUUID(), file, status: "pending" as const })),
    ] }));
    setSendError(null);
  }, [selectedConversation, phaseA, isViewingOthers, fileSendingConversationId, fileQueues]);

  const removeQueuedFile = useCallback((id: string) => {
    if (!selectedId) return;
    setFileQueues((previous) => ({ ...previous, [selectedId]: (previous[selectedId] ?? []).filter((entry) => entry.id !== id) }));
  }, [selectedId]);

  const sendFileEntries = useCallback(async (conversation: ZaloConversation, entries: QueuedZaloFile[]) => {
    if (!entries.length || fileSendLock.current || fileSendingConversationId || isViewingOthers || conversation.account.status !== "connected") return;
    const limits = phaseA?.multiFileSend;
    if (!limits?.supported) { setSendError("Backend chưa hỗ trợ gửi nhiều tệp."); return; }
    const invalid = validateZaloUpload(entries.map((entry) => entry.file), limits);
    if (invalid) { setSendError(invalid); return; }
    const conversationId = conversation.conversationId;
    const ids = entries.map((entry) => entry.id);
    const requestId = crypto.randomUUID();
    fileSendLock.current = true;
    setFileSendingConversationId(conversationId);
    setFileQueues((previous) => ({ ...previous, [conversationId]: (previous[conversationId] ?? []).map((entry) => {
      const batchIndex = ids.indexOf(entry.id);
      return batchIndex < 0 ? entry : { ...entry, status: "sending", requestId, batchIndex };
    }) }));
    setSendError(null);
    const form = new FormData();
    form.set("conversationId", conversationId); form.set("requestId", requestId); form.set("confirm", "true");
    entries.forEach((entry) => form.append("files", entry.file));
    type FileActionResult = { sourceAccountId?: string; files?: BackendFileStatus[] };
    let result: FileActionResult | null = null;
    let failure: string | null = null;
    let pollBusy = false;
    let finished = false;
    const pollController = new AbortController();
    const poll = setInterval(() => {
      if (pollBusy || finished) return;
      pollBusy = true;
      apiFetch<{ result?: FileActionResult }>(`inbox/zalo/actions/${requestId}`, { signal: pollController.signal })
        .then((action) => {
          if (finished || action.result?.sourceAccountId !== conversation.account.accountId) return;
          const progress = action.result.files;
          setFileQueues((previous) => ({ ...previous, [conversationId]: (previous[conversationId] ?? []).map((entry) => {
            const index = ids.indexOf(entry.id);
            const file = progress?.find((item) => item.index === index);
            if (index < 0 || !file) return entry;
            return file.status === "SUCCESS" || file.status === "FAILED" || file.status === "UNCERTAIN"
              ? mergeUploadResult([entry], ids, progress)[0]
              : { ...entry, status: file.phase === "uploading" ? "uploading" : "sending" };
          }) }));
        }).catch(() => undefined).finally(() => { pollBusy = false; });
    }, 1500);
    try {
      result = await apiFetch<FileActionResult>("/api/zalo/inbox/files", { method: "POST", body: form, signal: AbortSignal.timeout(150_000) });
    } catch (caught) {
      failure = caught instanceof Error ? caught.message : "Không xác nhận được tác vụ gửi tệp.";
      try {
        const status = await apiFetch<{ result?: FileActionResult | null }>(`inbox/zalo/actions/${requestId}`, { signal: AbortSignal.timeout(10_000) });
        result = status.result ?? null;
      } catch { /* Unknown outcome: never automatically retry. */ }
      if (!result && caught instanceof ApiError && [400, 422].includes(caught.status)) {
        result = { sourceAccountId: conversation.account.accountId, files: entries.map((_, index) => ({ index, status: "FAILED", messageId: null, errorCode: "VALIDATION_REJECTED" })) };
      }
    } finally { finished = true; clearInterval(poll); pollController.abort(); fileSendLock.current = false; }
    if (result && result.sourceAccountId !== conversation.account.accountId) {
      failure = "Tài khoản nguồn trả về không khớp; không tự gửi lại."; result = null;
    }
    const settled = mergeUploadResult(entries.map((entry, batchIndex) => ({ ...entry, requestId, batchIndex })), ids, result?.files);
    setFileQueues((previous) => ({ ...previous, [conversationId]: (previous[conversationId] ?? []).map((entry) => settled.find((item) => item.id === entry.id) ?? entry) }));
    if (selectedIdRef.current === conversationId) {
      setSendError(failure);
      setPhaseANotice(result?.files?.every((file) => file.status === "SUCCESS") ? "Zalo đã xác nhận toàn bộ tệp." : "Có tệp chưa được xác nhận. Kiểm tra trạng thái từng tệp; không tự gửi lại.");
    }
    setFileSendingConversationId(null);
    if (result?.files?.some((file) => file.status === "SUCCESS")) void refreshConversation(conversationId);
    focusComposer();
  }, [fileSendingConversationId, isViewingOthers, phaseA, refreshConversation, focusComposer]);

  const checkFileStatus = useCallback(async (conversation: ZaloConversation, id: string) => {
    const current = fileQueues[conversation.conversationId] ?? [];
    const entry = current.find((item) => item.id === id && item.status === "uncertain" && item.requestId);
    if (!entry?.requestId) return;
    try {
      const action = await apiFetch<{ result?: { sourceAccountId?: string; files?: BackendFileStatus[] } }>(`inbox/zalo/actions/${entry.requestId}`);
      if (action.result?.sourceAccountId !== conversation.account.accountId) throw new Error("Tài khoản nguồn không khớp.");
      const batch = current.filter((item) => item.requestId === entry.requestId);
      const ids = Array.from({ length: Math.max(...batch.map((item) => item.batchIndex ?? 0)) + 1 }, (_, index) => batch.find((item) => item.batchIndex === index)?.id ?? "removed");
      const settled = mergeUploadResult(batch, ids, action.result.files);
      setFileQueues((previous) => ({ ...previous, [conversation.conversationId]: (previous[conversation.conversationId] ?? []).map((item) => settled.find((next) => next.id === item.id) ?? item) }));
    } catch (caught) { if (selectedIdRef.current === conversation.conversationId) setSendError(caught instanceof Error ? caught.message : "Chưa đọc được trạng thái; không tự gửi lại."); }
  }, [fileQueues]);

  useEffect(() => {
    if (!selectedId) return;
    focusComposer();
  }, [focusComposer, selectedId]);

  const unreadTotal = useMemo(
    () => conversations.reduce((total, conversation) => total + conversation.unreadCount, 0),
    [conversations],
  );

  // Jump to the newest message whenever a different thread opens or it grows.
  useEffect(() => {
    if (!selectedConversation || threadSearchOpen) return;
    bottomRef.current?.scrollIntoView({ block: "end" });
    // Keyed on the thread and its length, not the object: re-running on every
    // 10s refresh would yank the user back down mid-scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversation?.conversationId, selectedConversation?.messageCount]);

  const selectedAccountId = selectedConversation?.account.accountId ?? null;
  const selectedViewedAsUserId = selectedConversation?.viewedAsUserId ?? null;
  const selectedConversationId = selectedConversation?.conversationId ?? null;
  const activeSender = isCurrentGroupSender(senderTarget, selectedConversation) ? senderTarget : null;
  const senderKey = activeSender
    ? `${activeSender.sourceAccountId}:${activeSender.groupId}:${activeSender.userId}` : null;

  const openMemberProfile = (member: GroupSender) => {
    if (!selectedConversation || selectedConversation.threadType !== "GROUP" || !member.userId) return;
    setSenderResult(null);
    setSenderTarget({ ...member, sourceAccountId: selectedConversation.account.accountId,
      conversationId: selectedConversation.conversationId, groupId: selectedConversation.threadId });
    setThreadSearchOpen(false); setToolsConversationId(null); setDetailsOpen(true);
  };

  useEffect(() => {
    if (!detailsOpen || !activeSender || !senderKey || isViewingOthers) return;
    const controller = new AbortController();
    const target = activeSender;
    const key = senderKey;
    apiFetch<ContactProfile>(
      `integrations/zalo-personal/accounts/${encodeURIComponent(target.sourceAccountId)}/contacts/${encodeURIComponent(target.userId)}/profile`,
      { signal: controller.signal },
    ).then((data) => {
      if (!isMatchingSenderProfile(target, data)) {
        throw new Error("Profile không khớp người gửi hoặc tài khoản nguồn.");
      }
      if (!controller.signal.aborted) setSenderResult({ key, data, error: null });
    }).catch((error) => {
      if (!controller.signal.aborted) setSenderResult({ key, data: null,
        error: error instanceof Error ? error.message : "Profile chưa khả dụng." });
    });
    return () => controller.abort();
  }, [activeSender, detailsOpen, isViewingOthers, senderKey]);

  const selectedGroupId = selectedConversation?.threadType === "GROUP" ? selectedConversation.threadId : null;
  useEffect(() => {
    // Not gated on `detailsOpen`: the composer's @mention autocomplete needs
    // this roster too, not just the info panel.
    if (activeSender || isViewingOthers || !selectedConversationId || !selectedGroupId) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading belongs to this group's roster request
    setMembersPendingId(selectedConversationId);
    apiFetch<GroupMembersResponse>(
      `inbox/zalo/conversations/${encodeURIComponent(selectedConversationId)}/members`,
      { signal: controller.signal },
    ).then((data) => {
      if (!controller.signal.aborted && data.conversationId === selectedConversationId &&
          data.sourceAccountId === selectedAccountId && data.groupId === selectedGroupId) {
        setMembersResult(data);
      }
    }).catch(() => { /* Keep the existing group cache when the roster is unavailable. */ })
      .finally(() => { if (!controller.signal.aborted) setMembersPendingId(null); });
    return () => controller.abort();
  }, [activeSender, isViewingOthers, selectedAccountId, selectedConversationId, selectedGroupId]);

  useEffect(() => {
    if (!detailsOpen || !selectedConversationId || isViewingOthers || activeSender) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- panel state must not leak across selection/read-only mode changes
      setProfileLoading(false);
      setProfileError(null);
      setProfileState(null);
      return;
    }

    const controller = new AbortController();
    const conversationId = selectedConversationId;
    setProfileLoading(true);
    setProfileError(null);
    setProfileState(null);

    apiFetch<ZaloConversationProfile>(
      `inbox/zalo/conversations/${encodeURIComponent(conversationId)}/profile`,
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setProfileState({ conversationId, data });
      })
      .catch((caughtError) => {
        if (controller.signal.aborted) return;
        setProfileError(
          caughtError instanceof Error ? caughtError.message : "Không tải được hồ sơ Zalo.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });

    return () => controller.abort();
  }, [activeSender, detailsOpen, isViewingOthers, selectedConversationId]);

  // Reloads the tag catalogue whenever the open thread's nick changes. Tags
  // are scoped per user now, not per nick — the same catalogue comes back
  // no matter which of the user's nicks is selected. When viewing another
  // member's inbox, this fetches that member's catalogue through the
  // org-scoped admin endpoint instead.
  useEffect(() => {
    if (!selectedAccountId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing stale tags for the previous thread, not loading data
      setTags([]);
      return;
    }
    const viewedAsUserId = selectedViewedAsUserId;
    if (isViewingOthers && (!viewedAsUserId || !org)) {
      setTags([]);
      return;
    }
    let cancelled = false;
    const request =
      viewedAsUserId && org
        ? listMemberZaloTags(org.organization.id, viewedAsUserId, selectedAccountId)
        : apiFetch<ZaloTag[]>(`inbox/zalo/tags?accountId=${selectedAccountId}`);
    request
      .then((result) => {
        if (!cancelled) setTags(result);
      })
      .catch(() => {
        if (!cancelled) setTags([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isViewingOthers, org, selectedAccountId, selectedViewedAsUserId]);

  const applyConversationTags = useCallback(
    async (conversationId: string, tagIds: string[]) => {
      setTagBusy(true);
      setSendError(null);
      try {
        const viewedAsUserId = selectedViewedAsUserId;
        if (viewedAsUserId && org) {
          await setMemberConversationTags(org.organization.id, viewedAsUserId, conversationId, tagIds);
        } else {
          await apiFetch(`inbox/zalo/conversations/${conversationId}/tags`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tags: tagIds }),
          });
        }
        setConversations((previous) =>
          previous.map((item) =>
            item.conversationId === conversationId
              ? { ...item, tags: tags.filter((tag) => tagIds.includes(tag.id)) }
              : item,
          ),
        );
      } catch (caughtError) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : "Không cập nhật được tag.",
        );
      } finally {
        setTagBusy(false);
      }
    },
    [org, selectedViewedAsUserId, tags],
  );

  const handleCreateTag = useCallback(async () => {
    const name = tagDraft.trim();
    if (!name || !selectedAccountId || !selectedConversation) return;
    setTagBusy(true);
    setSendError(null);
    try {
      const viewedAsUserId = selectedViewedAsUserId;
      const created =
        viewedAsUserId && org
          ? await createMemberZaloTag(org.organization.id, viewedAsUserId, {
              accountId: selectedAccountId,
              name,
            })
          : await apiFetch<ZaloTag>("inbox/zalo/tags", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ accountId: selectedAccountId, name }),
            });
      setTags((previous) => [...previous, created]);
      setTagDraft("");
      const nextTagIds = [...selectedConversation.tags.map((tag) => tag.id), created.id];
      if (viewedAsUserId && org) {
        await setMemberConversationTags(
          org.organization.id,
          viewedAsUserId,
          selectedConversation.conversationId,
          nextTagIds,
        );
      } else {
        await apiFetch(`inbox/zalo/conversations/${selectedConversation.conversationId}/tags`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tags: nextTagIds }),
        });
      }
      setConversations((previous) =>
        previous.map((item) =>
          item.conversationId === selectedConversation.conversationId
            ? { ...item, tags: [...item.tags, created] }
            : item,
        ),
      );
    } catch (caughtError) {
      setSendError(caughtError instanceof Error ? caughtError.message : "Không tạo được tag.");
    } finally {
      setTagBusy(false);
    }
  }, [org, selectedViewedAsUserId, tagDraft, selectedAccountId, selectedConversation]);

  const handleChangeTagColor = useCallback(
    async (tagId: string, color: string) => {
      setColorPickerTagId(null);
      setTagBusy(true);
      setSendError(null);
      try {
        const viewedAsUserId = selectedViewedAsUserId;
        const updated =
          viewedAsUserId && org
            ? await updateMemberZaloTag(org.organization.id, viewedAsUserId, tagId, { color })
            : await apiFetch<ZaloTag>(`inbox/zalo/tags/${tagId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ color }),
              });
        setTags((previous) =>
          previous.map((tag) => (tag.id === tagId ? updated : tag)),
        );
        setConversations((previous) =>
          previous.map((item) => ({
            ...item,
            tags: item.tags.map((tag) => (tag.id === tagId ? updated : tag)),
          })),
        );
      } catch (caughtError) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : "Không đổi được màu tag.",
        );
      } finally {
        setTagBusy(false);
      }
    },
    [org, selectedViewedAsUserId],
  );

  /** Deletes the tag outright — it comes off every conversation it was on (backend FK cascade). */
  const handleDeleteTag = useCallback(
    async (tag: ZaloTag) => {
      if (
        !window.confirm(
          `Xoá hẳn tag "${tag.name}"? Tag sẽ bị gỡ khỏi mọi hội thoại đang dùng nó.`,
        )
      ) {
        return;
      }
      setColorPickerTagId(null);
      setTagBusy(true);
      setSendError(null);
      try {
        const viewedAsUserId = selectedViewedAsUserId;
        if (viewedAsUserId && org) {
          await deleteMemberZaloTag(org.organization.id, viewedAsUserId, tag.id);
        } else {
          await apiFetch(`inbox/zalo/tags/${tag.id}`, { method: "DELETE" });
        }
        setTags((previous) => previous.filter((item) => item.id !== tag.id));
        setConversations((previous) =>
          previous.map((item) => ({
            ...item,
            tags: item.tags.filter((item2) => item2.id !== tag.id),
          })),
        );
      } catch (caughtError) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : "Không xoá được tag.",
        );
      } finally {
        setTagBusy(false);
      }
    },
    [org, selectedViewedAsUserId],
  );

  /**
   * The nick can go "mất kết nối" between the periodic conversation refresh
   * — session dropped, needs a fresh handshake — without the user ever
   * leaving the inbox to notice. Lets them retry right from the composer
   * instead of having to find the nick again in Cài đặt > Zalo.
   */
  const handleReconnectAccount = useCallback(
    async (accountId: string) => {
      if (reconnectingAccountId) return;

      setReconnectingAccountId(accountId);
      setSendError(null);
      try {
        const account = await reconnectZaloPersonalAccount(accountId);
        if (!account.connected) {
          setSendError("Không thể kết nối lại — nick này cần quét lại mã QR trong Cài đặt.");
          return;
        }
        await Promise.all([loadAccounts(), loadConversations({ silent: true })]);
      } catch (caughtError) {
        setSendError(getZaloPersonalErrorMessage(caughtError));
      } finally {
        setReconnectingAccountId(null);
      }
    },
    [loadAccounts, loadConversations, reconnectingAccountId],
  );

  const selectConversation = useCallback(
    async (conversation: ZaloConversation) => {
      const changingThread = selectedIdRef.current !== conversation.conversationId;
      selectedIdRef.current = conversation.conversationId;
      setSelectedId(conversation.conversationId);
      setMobileView("chat");
      setSenderTarget(null);
      setMembersResult(null);
      if (changingThread) setDraft("");
      setSendError(null);
      setPhaseANotice(null);
      setAddMemberOpen(false);
      setReactionPickerFor(null);
      setReplyTarget(null);

      // Opening a thread whose nick has dropped is the first sign the user
      // gets of it — retry the handshake right away instead of waiting for
      // them to notice and tap the composer themselves.
      if (
        needsManualReconnect(conversation.account.status) &&
        !isViewingOthers &&
        reconnectingAccountId !== conversation.account.accountId
      ) {
        void handleReconnectAccount(conversation.account.accountId);
      }
      focusComposer();
      // Read-only: viewing another member's inbox never marks it read for
      // them — there's no endpoint for it, and it isn't ours to mark anyway.
      if (conversation.unreadCount === 0 || isViewingOthers) return;

      setInboxError(null);
      const previousUnreadCount = conversation.unreadCount;
      setConversations((previous) =>
        previous.map((item) =>
          item.conversationId === conversation.conversationId ? { ...item, unreadCount: 0 } : item,
        ),
      );
      try {
        await apiFetch(`inbox/zalo/conversations/${conversation.conversationId}/read`, {
          method: "PATCH",
          signal: AbortSignal.timeout(8000),
        });
      } catch (caughtError) {
        // Do not leave the badge cleared when Zalo or the API rejected the
        // read receipt. Preserve any newer unread count received meanwhile.
        setConversations((previous) =>
          previous.map((item) =>
            item.conversationId === conversation.conversationId
              ? { ...item, unreadCount: Math.max(item.unreadCount, previousUnreadCount) }
              : item,
          ),
        );
        setInboxError(
          caughtError instanceof Error
            ? caughtError.message
            : "Không đánh dấu được hội thoại là đã đọc.",
        );
      }
    },
    [focusComposer, handleReconnectAccount, isViewingOthers, reconnectingAccountId],
  );

  const openSyncedConversation = useCallback(
    async (conversationId: string, notice?: string) => {
      const conversation = notice ? await refreshConversation(conversationId) : conversationsRef.current.find(
        (item) => item.conversationId === conversationId,
      ) ?? await refreshConversation(conversationId);
      setConversations(previous => previous.some(item => item.conversationId === conversationId) ? previous : sortConversations([...previous, conversation]));
      if (notice) { setAccountFilter(conversation.account.accountId); setFilter("all"); setQuery(""); }
      await selectConversation(conversation);
      if (notice) setPhaseANotice(notice);
    },
    [selectConversation, refreshConversation],
  );

  // Mirrors the open thread into the URL. `replace`, not `push`: switching
  // threads is not a page the back button should have to walk back through.
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (selectedId) params.set(CONVERSATION_PARAM, selectedId);
    else params.delete(CONVERSATION_PARAM);
    const nextQuery = params.toString();
    router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, {
      scroll: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectedId is the source of truth; re-running on a searchParams identity change would fight the user
  }, [selectedId]);

  // Opens the top thread when nothing is selected — a first visit, or a
  // ?conversation= id that no longer exists (unlinked nick, cleared filter).
  // Waits for the first load so a shared link is not overwritten before the
  // thread it names has arrived.
  useEffect(() => {
    if (initialInboxLoading || filteredConversations.length === 0) return;
    // On phones/tablets the first screen and the Back action belong to the
    // list. Auto-selecting a thread would immediately reopen the chat and
    // send a read receipt before the user chooses a conversation.
    if (window.innerWidth < 1024) return;
    if (
      selectedId &&
      conversations.some(
        (conversation) => conversation.conversationId === selectedId,
      )
    ) {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the default selection only exists once the list has loaded
    void selectConversation(filteredConversations[0]);
  }, [
    conversations,
    filteredConversations,
    initialInboxLoading,
    selectConversation,
    selectedId,
  ]);

  const handleTogglePin = useCallback(
    async (conversation: ZaloConversation) => {
      const pinned = !conversation.pinnedAt;
      setInboxError(null);
      try {
        const viewedAsUserId = conversation.viewedAsUserId;
        const result =
          viewedAsUserId && org
            ? await setMemberConversationPinned(
                org.organization.id,
                viewedAsUserId,
                conversation.conversationId,
                pinned,
              )
            : await apiFetch<{ pinnedAt: string | null }>(
                `inbox/zalo/conversations/${conversation.conversationId}/pin`,
                { method: "PATCH", body: JSON.stringify({ pinned }) },
              );
        setConversations((previous) =>
          sortConversations(
            previous.map((item) =>
              item.conversationId === conversation.conversationId
                ? { ...item, pinnedAt: result.pinnedAt }
                : item,
            ),
          ),
        );
      } catch {
        setInboxError("Không cập nhật được ghim hội thoại.");
      }
    },
    [org],
  );

  const jumpToMessage = useCallback(async (messageId: string) => {
    const conversation = selectedConversation;
    if (!conversation) return false;
    const scroll = () => {
      const node = document.getElementById(`zalo-message-${messageId}`);
      node?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.querySelectorAll("[data-search-highlight]").forEach(element => element.removeAttribute("data-search-highlight"));
      node?.setAttribute("data-search-highlight", "true");
      node?.focus({ preventScroll: true });
    };
    if (conversation.messages.some((message) => message.messageId === messageId)) { scroll(); return true; }
    if (isViewingOthers) { setInboxError("Tin nhắn gốc chưa nằm trong lịch sử đã tải ở chế độ chỉ xem."); return false; }
    try {
      const context = await apiFetch<{ conversationId: string; sourceAccountId: string; messages: ZaloMessage[] }>(
        `inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}/messages/${encodeURIComponent(messageId)}/context`,
      );
      if (selectedIdRef.current !== conversation.conversationId) return;
      if (context.conversationId !== conversation.conversationId || context.sourceAccountId !== conversation.account.accountId) throw new Error("Ngữ cảnh tin nhắn không khớp tài khoản.");
      if (!context.messages.some(message => message.messageId === messageId)) throw new Error("Tin nhắn không còn trong lịch sử được phép xem.");
      setConversations((current) => current.map((item) => item.conversationId !== context.conversationId ? item : {
        ...item, messages: [...new Map([...item.messages, ...context.messages].map((message) => [message.messageId, message])).values()]
          .sort((a, b) => a.sentAt.localeCompare(b.sentAt)),
      }));
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => { scroll(); resolve(); })));
      return true;
    } catch (error) {
      if (selectedIdRef.current === conversation.conversationId) setInboxError(error instanceof Error ? error.message : "Tin nhắn gốc không khả dụng.");
      return false;
    }
  }, [selectedConversation, isViewingOthers]);

  useEffect(() => {
    const target = searchJumpRef.current;
    if (!target || selectedConversation?.conversationId !== target.conversationId) return;
    searchJumpRef.current = null;
    void jumpToMessage(target.messageId);
  }, [selectedConversation, jumpToMessage]);

  const jumpToQuotedMessage = useCallback(async (message: ZaloMessage) => {
    const conversation = selectedConversation;
    const quote = message.quotedMessage;
    if (!conversation || !quote?.msgId || quoteJumpingId) return;
    const matches = (item: ZaloMessage) => item.id === String(quote.msgId) && (!quote.uidFrom || (item.senderId ?? item.from.id) === quote.uidFrom);
    const loaded = conversation.messages.find(matches);
    if (loaded) { await jumpToMessage(loaded.messageId); return; }
    if (isViewingOthers) { setInboxError("Tin nhắn được trích dẫn chưa nằm trong lịch sử đã tải ở chế độ xem thành viên."); return; }
    setQuoteJumpingId(message.messageId);
    try {
      let oldest = conversation.messages[0]?.sentAt;
      const history: ZaloMessage[] = [];
      // Search indexed history only; never sync/mutate or guess a provider id as a database id.
      for (let page = 0; oldest && page < 10; page++) {
        const data = await apiFetch<{messages: ZaloMessage[]; hasMore: boolean}>(`inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}/messages?${new URLSearchParams({before:oldest,limit:"100"})}`);
        if (selectedIdRef.current !== conversation.conversationId) return;
        history.push(...data.messages);
        const original = data.messages.find(matches);
        if (original) {
          setConversations(current => current.map(item => item.conversationId === conversation.conversationId ? {...item,messages:mergeZaloMessagePages(item.messages,history)} : item));
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const node = document.getElementById(`zalo-message-${original.messageId}`);
            node?.scrollIntoView({behavior:"smooth",block:"center"}); node?.focus({preventScroll:true});
          }));
          return;
        }
        const next = data.messages[0]?.sentAt;
        if (!data.hasMore || !next || next >= oldest) break;
        oldest = next;
      }
      setInboxError("Chưa tìm thấy tin gốc trong lịch sử đã đồng bộ (tối đa 1.000 tin cũ mỗi lần tìm). Hãy tải thêm lịch sử rồi thử lại.");
    } catch (error) {
      if (selectedIdRef.current === conversation.conversationId) setInboxError(error instanceof Error ? error.message : "Không tải được tin gốc.");
    } finally { setQuoteJumpingId(null); }
  }, [selectedConversation, quoteJumpingId, jumpToMessage, isViewingOthers]);

  const onPhaseARecalled = useCallback((messageId: string, mode: "EVERYONE" | "ONLY_ME", undoneAt?: string) => {
    setConversations((previous) => previous.map((conversation) => ({
      ...conversation,
      messages: mode === "ONLY_ME"
        ? conversation.messages.filter((item) => item.messageId !== messageId)
        : conversation.messages.map((item) => item.messageId === messageId ? { ...item, undoneAt: undoneAt ?? item.undoneAt } : item),
    })));
  }, []);

  const handleSend = useCallback(async () => {
    const conversation = selectedConversation;
    const submittedDraft = draft;
    const submittedAttachment = attachment;
    const text = submittedDraft.trim();
    // `text` strips leading whitespace `draftMentions` positions were
    // computed against — shift them back in step, or Zalo would highlight
    // the wrong substring.
    const leadingTrim = submittedDraft.length - submittedDraft.trimStart().length;
    const submittedMentions = draftMentions
      .map((mention) => ({ ...mention, pos: mention.pos - leadingTrim }))
      .filter(
        (mention) =>
          mention.pos >= 0 &&
          mention.pos + mention.len <= text.length &&
          text.charAt(mention.pos) === "@",
      );
    const quote = replyTarget && replyTarget.conversationId === conversation?.conversationId
      ? conversation.messages.find((message) => message.messageId === replyTarget.message.messageId) ?? replyTarget.message : null;
    if (!conversation || (!text && !submittedAttachment) || sending || sendInFlightRef.current) {
      focusComposer();
      return;
    }

    // Either the backend reports the session as mid-relogin (RECONNECTING —
    // the retry loop below waits it out), or the FE's own manual reconnect
    // attempt (triggered on open, see `needsManualReconnect`) is still in
    // flight and might land before this request does either way.
    if (
      !canAttemptSend(conversation.account.status) &&
      reconnectingAccountId !== conversation.account.accountId
    ) {
      setSendError(accountBlockedSendMessage(conversation.account.status));
      focusComposer();
      return;
    }

    if (quote && (submittedAttachment || !text || text.length > 4000 || !quote.canQuote || quote.undoneAt)) {
      setSendError("Trả lời chỉ hỗ trợ văn bản tối đa 4000 ký tự và tin nhắn có metadata trích dẫn hợp lệ.");
      return;
    }

    sendInFlightRef.current = true;
    const conversationId = conversation.conversationId;
    setSending(true);
    setSendError(null);
    // Clear immediately, like Zalo Desktop, so the user can start composing
    // the next message while this request is still in flight. The textarea is
    // deliberately not disabled during `sending`.
    setDraft("");
    setDraftMentions([]);
    clearAttachment();
    focusComposer();

    // multipart only when there is a file: a text reply has no reason to
    // pay for form encoding. Built once and reused across retries below.
    let init: RequestInit;
    const sendKey = JSON.stringify([conversation.conversationId, conversation.account.accountId, conversation.threadId, text]);
    if (!quote && (sendAttemptRef.current?.key !== sendKey || sendAttemptRef.current.attachment !== submittedAttachment)) {
      sendAttemptRef.current = { key: sendKey, attachment: submittedAttachment, requestId: crypto.randomUUID() };
    }
    if (quote) {
      const key = JSON.stringify([conversation.conversationId, quote.messageId, text]);
      if (replyAttemptRef.current?.key !== key) replyAttemptRef.current = { key, requestId: crypto.randomUUID() };
      init = { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: replyAttemptRef.current.requestId, message: text }) };
    } else if (submittedAttachment) {
      const form = new FormData();
      form.set("requestId", sendAttemptRef.current!.requestId);
      form.set("accountId", conversation.account.accountId);
      form.set("threadId", conversation.threadId);
      if (text) form.set("message", text);
      form.set("file", submittedAttachment);
      init = { method: "POST", body: form };
    } else {
      init = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: sendAttemptRef.current!.requestId,
          accountId: conversation.account.accountId,
          threadId: conversation.threadId,
          message: text,
          ...(submittedMentions.length ? { mentions: submittedMentions } : {}),
        }),
      };
    }

    const optimisticId = `pending-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let optimisticShown = false;

    // Shown for every non-quote send, immediately — otherwise the composer
    // clears and the user stares at an unchanged conversation for the whole
    // round trip, with nothing telling them the message is in flight.
    const showOptimisticMessage = () => {
      if (optimisticShown || quote) return;
      optimisticShown = true;
      setConversations((previous) =>
        previous.map((item) =>
          item.conversationId === conversationId
            ? {
                ...item,
                messages: [
                  ...item.messages,
                  {
                    id: optimisticId,
                    messageId: optimisticId,
                    message: text || null,
                    messageType: submittedAttachment ? "chat.attachment" : "webchat",
                    attachment: null,
                    sentAt: new Date().toISOString(),
                    undoneAt: null,
                    from: { id: null, name: null },
                    isFromSelf: true,
                    reactions: [],
                    pending: true,
                  },
                ],
              }
            : item,
        ),
      );
    };

    const removeOptimisticMessage = () => {
      if (!optimisticShown) return;
      setConversations((previous) =>
        previous.map((item) =>
          item.conversationId === conversationId
            ? { ...item, messages: item.messages.filter((item2) => item2.id !== optimisticId) }
            : item,
        ),
      );
    };

    const viewedAsUserId = conversation.viewedAsUserId;

    showOptimisticMessage();

    const attempt = async (): Promise<void> => {
      try {
        if (quote) {
          const result = await apiFetch<{ sent: boolean; messageId: string }>(`inbox/zalo/messages/${encodeURIComponent(quote.messageId)}/reply`, init);
          if (!isConfirmedZaloAction(result, "reply")) throw new Error("Backend chưa xác nhận trả lời. Không tự gửi lại.");
          replyAttemptRef.current = null;
          if (selectedIdRef.current === conversationId) setReplyTarget(null);
        } else if (viewedAsUserId && org) {
          // Admin sending as another member's nick — a separate,
          // org-scoped endpoint instead of the caller's own inbox.
          await sendMemberZaloMessage(org.organization.id, viewedAsUserId, {
            accountId: conversation.account.accountId,
            threadId: conversation.threadId,
            message: text || undefined,
            file: submittedAttachment ?? undefined,
          });
        } else {
          const result = await apiFetch<{ status?: string }>("inbox/zalo/messages", init);
          if (result.status === "FAILED") sendAttemptRef.current = null;
          assertConfirmedZaloSend(result);
        }
        sendAttemptRef.current = null;
        removeOptimisticMessage();
        await refreshConversation(conversationId);
      } catch (caughtError) {
        // A nick mid-relogin was already waited out inside `apiFetch`
        // (ZALO_RECONNECT_WAIT_MS), so reaching here means it really failed.
        removeOptimisticMessage();
        // Never throw away a failed message. If the user already started the
        // next one, put the failed text above it instead of replacing it.
        if (selectedIdRef.current === conversationId) {
          setSendError(
            caughtError instanceof Error ? caughtError.message : "Không thể gửi tin nhắn Zalo.",
          );
          if (submittedDraft.trim()) {
            setDraft((current) => (current ? `${submittedDraft}\n${current}` : submittedDraft));
          }
          if (submittedAttachment) {
            setAttachment((current) => current ?? submittedAttachment);
          }
        }
      }
    };

    try {
      await attempt();
    } finally {
      sendInFlightRef.current = false;
      setSending(false);
      if (selectedIdRef.current === conversation.conversationId) focusComposer();
    }
  }, [attachment, clearAttachment, draft, draftMentions, focusComposer, refreshConversation, org, reconnectingAccountId, replyTarget, selectedConversation, sending]);

  const handleUndo = useCallback(
    async (message: ZaloMessage) => {
      if (undoingId || message.undoneAt) return;

      setUndoingId(message.messageId);
      setSendError(null);
      try {
        const viewedAsUserId = selectedViewedAsUserId;
        const result =
          viewedAsUserId && org
            ? await undoMemberZaloMessage(org.organization.id, viewedAsUserId, message.messageId)
            : await apiFetch<{ undoneAt: string }>(
                `inbox/zalo/messages/${message.messageId}/undo`,
                { method: "POST" },
              );
        setConversations((previous) =>
          previous.map((conversation) => ({
            ...conversation,
            messages: conversation.messages.map((item) =>
              item.messageId === message.messageId ? { ...item, undoneAt: result.undoneAt } : item,
            ),
          })),
        );
      } catch (caughtError) {
        setSendError(
          caughtError instanceof Error ? caughtError.message : "Không thu hồi được tin nhắn.",
        );
      } finally {
        setUndoingId(null);
      }
    },
    [org, selectedViewedAsUserId, undoingId],
  );

  /** Reacts with `icon`, or clears the caller's reaction if already set to it. */
  const handleReact = useCallback(
    async (message: ZaloMessage, icon: string) => {
      if (reactingId || !selectedConversation || !canAttemptSend(selectedConversation.account.status)) return;
      setReactionPickerFor(null);
      const selfIcon = message.reactions.find((item) => item.isFromSelf)?.icon;
      const nextIcon = selfIcon === icon ? "" : icon;
      const key = JSON.stringify([message.messageId, nextIcon]);
      if (reactionAttemptRef.current?.key !== key) reactionAttemptRef.current = { key, requestId: crypto.randomUUID() };

      setReactingId(message.messageId);
      setSendError(null);
      try {
        const viewedAsUserId = selectedViewedAsUserId;
        if (viewedAsUserId && org) {
          await reactToMemberZaloMessage(org.organization.id, viewedAsUserId, message.messageId, nextIcon);
        } else {
          const result = await apiFetch<{ icon: string }>(`inbox/zalo/messages/${message.messageId}/reaction`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ icon: nextIcon, requestId: reactionAttemptRef.current.requestId }),
          });
          if (!isConfirmedZaloAction(result, "reaction", nextIcon)) throw new Error("Backend chưa xác nhận cảm xúc.");
        }
        reactionAttemptRef.current = null;
        setConversations((previous) =>
          previous.map((conversation) => ({
            ...conversation,
            messages: conversation.messages.map((item) =>
              item.messageId === message.messageId
                ? {
                    ...item,
                    reactions: nextIcon
                      ? [
                          ...item.reactions.filter((r) => !r.isFromSelf),
                          {
                            icon: nextIcon,
                            senderId: null,
                            senderName: null,
                            isFromSelf: true,
                          },
                        ]
                      : item.reactions.filter((r) => !r.isFromSelf),
                  }
                : item,
            ),
          })),
        );
      } catch (caughtError) {
        if (selectedIdRef.current === selectedConversation.conversationId) setSendError(
          caughtError instanceof Error ? caughtError.message : "Không thả được cảm xúc.",
        );
      } finally {
        setReactingId(null);
      }
    },
    [org, reactingId, selectedViewedAsUserId, selectedConversation],
  );

  const closeContactSearch = useCallback(() => {
    setContactSearchOpen(false);
    setContactSearchPhone("");
    setContactSearchError(null);
    setContactSearchResult(null);
    setFriendRequestMessage("");
    setFriendRequestFeedback(null);
  }, []);

  const handleContactSearch = useCallback(async () => {
    const phoneNumber = contactSearchPhone.trim();
    if (!phoneNumber) {
      setContactSearchError("Vui lòng nhập số điện thoại.");
      return;
    }
    const accountId = contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) {
      setContactSearchError("Chưa có nick Zalo nào đang kết nối.");
      return;
    }
    setContactSearching(true);
    setContactSearchError(null);
    setContactSearchResult(null);
    setFriendRequestFeedback(null);
    try {
      const result = await apiFetch<ZaloContactSearchResult>(
        `inbox/zalo/contacts/search?accountId=${encodeURIComponent(accountId)}&phoneNumber=${encodeURIComponent(phoneNumber)}`,
      );
      setContactSearchResult(result);
    } catch (caughtError) {
      setContactSearchError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không tìm thấy người dùng Zalo với số điện thoại này.",
      );
    } finally {
      setContactSearching(false);
    }
  }, [accounts, contactSearchAccountId, contactSearchPhone]);

  /**
   * Opens the chat with a Zalo user by uid, whether or not this nick has
   * added them. Zalo allows the first message to someone who isn't a friend;
   * what it has no call for is creating an empty chat, so the thread is
   * materialised server-side and the composer takes it from there.
   */
  const openDirectChat = useCallback(
    async (accountId: string, userId: string, displayName?: string | null) => {
      const conversation = await apiFetch<ZaloConversation>(
        "inbox/zalo/conversations/direct",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId,
            userId,
            displayName: displayName ?? undefined,
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      await openSyncedConversation(
        conversation.conversationId,
        "Đã mở hội thoại. Bạn có thể gửi tin nhắn đầu tiên dù chưa kết bạn.",
      );
    },
    [openSyncedConversation],
  );

  /** "Nhắn tin" in the phone-search dialog — no friend request needed. */
  const handleMessageSearchResult = useCallback(async () => {
    if (!contactSearchResult) return;
    const accountId =
      contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) {
      setContactSearchError("Chưa có nick Zalo nào đang kết nối.");
      return;
    }
    setOpeningDirectChat(true);
    setContactSearchError(null);
    try {
      await openDirectChat(accountId, contactSearchResult.userId, contactSearchResult.displayName);
      closeContactSearch();
    } catch (caughtError) {
      setContactSearchError(
        caughtError instanceof Error
          ? caughtError.message
          : "Không mở được hội thoại với người này.",
      );
    } finally {
      setOpeningDirectChat(false);
    }
  }, [accounts, closeContactSearch, contactSearchAccountId, contactSearchResult, openDirectChat]);

  /**
   * "Nhắn tin" on a shared contact card. Opens the thread with that person
   * when one already exists in the inbox — matching the contact's own uid
   * first, then the uid Zalo resolves their phone to — and otherwise opens a
   * fresh one, friends or not. Only a failed lookup falls back to the
   * phone-search dialog, already filled in.
   */
  const messageContact = useCallback(
    (card: ZaloContactCard) => {
      const threadFor = (userId: string | null) =>
        userId
          ? conversationsRef.current.find(
              (item) => item.threadType === "USER" && item.threadId === userId,
            )
          : undefined;

      const known = threadFor(card.userId);
      if (known) {
        void selectConversation(known);
        return;
      }
      if (!card.phone) {
        setContactSearchPhone("");
        setContactSearchResult(null);
        setContactSearchError("Danh thiếp này không kèm số điện thoại.");
        setContactSearchOpen(true);
        return;
      }

      const accountId =
        selectedConversation?.account.accountId ??
        accounts.find((item) => item.connected)?.accountId;
      if (!accountId) {
        setContactSearchPhone(card.phone);
        setContactSearchError("Chưa có nick Zalo nào đang kết nối.");
        setContactSearchOpen(true);
        return;
      }

      setMessagingContact(true);
      void (async () => {
        try {
          const result = await apiFetch<ZaloContactSearchResult>(
            `inbox/zalo/contacts/search?accountId=${encodeURIComponent(accountId)}&phoneNumber=${encodeURIComponent(card.phone!)}`,
          );
          const thread = threadFor(result.userId);
          if (thread) {
            await selectConversation(thread);
            return;
          }
          // No thread with them yet — open one. Not being friends is not a
          // blocker: Zalo accepts a first message from a stranger, it just
          // has no call that creates an empty chat.
          await openDirectChat(accountId, result.userId, result.displayName);
        } catch (caughtError) {
          setContactSearchAccountId(accountId);
          setContactSearchPhone(card.phone!);
          setContactSearchResult(null);
          setContactSearchError(
            caughtError instanceof Error
              ? caughtError.message
              : "Không tìm thấy người dùng Zalo với số điện thoại này.",
          );
          setContactSearchOpen(true);
        } finally {
          setMessagingContact(false);
        }
      })();
    },
    [accounts, openDirectChat, selectConversation, selectedConversation],
  );

  const handleSendFriendRequest = useCallback(async () => {
    if (!contactSearchResult) return;
    const accountId = contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) return;
    setSendingFriendRequest(true);
    setFriendRequestFeedback(null);
    try {
      const result = await apiFetch<{ outcome: ZaloFriendRequestOutcome }>(
        `inbox/zalo/contacts/${encodeURIComponent(contactSearchResult.userId)}/friend-requests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId,
            message: friendRequestMessage.trim() || undefined,
          }),
        },
      );
      setFriendRequestFeedback(friendRequestOutcomeLabel(result.outcome));
      if (result.outcome !== "blocked") {
        setContactSearchResult((current) =>
          current
            ? {
                ...current,
                isFriend: result.outcome === "accepted_their_request" || current.isFriend,
                isRequested: result.outcome === "sent" || current.isRequested,
              }
            : current,
        );
      }
    } catch (caughtError) {
      setFriendRequestFeedback(
        caughtError instanceof Error ? caughtError.message : "Không gửi được lời mời kết bạn.",
      );
    } finally {
      setSendingFriendRequest(false);
    }
  }, [accounts, contactSearchAccountId, contactSearchResult, friendRequestMessage]);

  const loadOlderMessages = useCallback(
    async (conversation: ZaloConversation) => {
      if (loadingOlderRef.current) return;
      if (exhaustedThreads.has(conversation.conversationId)) return;

      const container = messagesContainerRef.current;
      const previousHeight = container?.scrollHeight ?? 0;
      const previousTop = container?.scrollTop ?? 0;
      loadingOlderRef.current = true;
      setLoadingOlder(true);
      setInboxError(null);
      let continueBackfill = false;
      try {
        let backfill: ZaloBackfillResult | null = null;
        let backfillError: string | null = null;
        let sourceConversation = conversation;

        if (!conversation.viewedAsUserId) {
          try {
            backfill = await apiFetch<ZaloBackfillResult>(
              `inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}/backfill`,
              { method: "POST" },
            );
          } catch (caughtError) {
            backfillError =
              caughtError instanceof Error
                ? caughtError.message
                : "Không đồng bộ thêm được lịch sử từ Zalo.";
          }
          if ((backfill?.messagesSynced ?? 0) > 0 || conversation.messages.length === 0) {
            sourceConversation =
              (await refreshConversation(conversation.conversationId)) ?? conversation;
          }
        }

        const oldest = sourceConversation.messages[0] ?? conversation.messages[0];
        if (!oldest) {
          // No message to page from at all. If the backfill actually ran and
          // confirmed there is nothing older, stop auto-loading this thread;
          // otherwise (backfill failed/unknown) leave it eligible for retry.
          if (!conversation.viewedAsUserId && backfill !== null && !backfill.hasMore) {
            setExhaustedThreads((previous) => new Set(previous).add(conversation.conversationId));
          }
          if (backfillError) {
            setInboxError(`Không đồng bộ thêm được lịch sử từ Zalo: ${backfillError}`);
          }
          return;
        }

        const rawResult =
          conversation.viewedAsUserId && org
            ? await getMemberZaloOlderMessages(
                org.organization.id,
                conversation.viewedAsUserId,
                conversation.conversationId,
                oldest.sentAt,
                OLDER_PAGE_SIZE,
              )
            : await apiFetch<{ messages: ZaloMessage[]; hasMore: boolean }>(
                `inbox/zalo/conversations/${conversation.conversationId}/messages?${new URLSearchParams(
                  { before: oldest.sentAt, limit: String(OLDER_PAGE_SIZE) },
                ).toString()}`,
              );
        // Both branches are served by the same backend `mapMessage`, just a
        // different FE-side type name — see `toZaloConversation` above.
        const result = {
          ...rawResult,
          messages: rawResult.messages as unknown as ZaloMessage[],
        };
        const backendConfirmedEnd = conversation.viewedAsUserId
          ? !result.hasMore
          : backfill !== null && !backfill.hasMore && !result.hasMore;
        if (backendConfirmedEnd) {
          setExhaustedThreads((previous) => new Set(previous).add(conversation.conversationId));
        }
        if (result.messages.length > 0) {
          setConversations((previous) =>
            previous.map((item) =>
              item.conversationId === conversation.conversationId
                ? {
                    ...item,
                    messages: mergeMessages(item.messages, result.messages),
                  }
                : item,
            ),
          );
          requestAnimationFrame(() => {
            if (selectedIdRef.current !== conversation.conversationId) return;
            const currentContainer = messagesContainerRef.current;
            if (!currentContainer) return;
            currentContainer.scrollTop =
              previousTop + currentContainer.scrollHeight - previousHeight;
          });
        } else if (backfill?.hasMore) {
          // Some Zalo history pages contain no persistable chat records (for
          // example only system events). Keep advancing while the backend
          // cursor actually moves; do not falsely label the thread exhausted.
          const priorCursor = backfillCursorRef.current.get(conversation.conversationId);
          const cursorMoved = backfill.nextCursor !== priorCursor;
          backfillCursorRef.current.set(conversation.conversationId, backfill.nextCursor);
          continueBackfill = cursorMoved;
        }
        if (backfillError) {
          setInboxError(`Không đồng bộ thêm được lịch sử từ Zalo: ${backfillError}`);
        }
      } catch {
        setInboxError("Không tải được tin nhắn cũ hơn.");
      } finally {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }

      if (continueBackfill && selectedIdRef.current === conversation.conversationId) {
        window.setTimeout(() => {
          const latest = conversationsRef.current.find(
            (item) => item.conversationId === conversation.conversationId,
          );
          if (latest) loadOlderMessagesRef.current(latest);
        }, 0);
      }
    },
    [exhaustedThreads, org, refreshConversation],
  );

  useEffect(() => {
    loadOlderMessagesRef.current = (conversation) => {
      void loadOlderMessages(conversation);
    };
  }, [loadOlderMessages]);

  const handleMessagesScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    const conversation = selectedConversation;
    if (!container || !conversation || loadingOlderRef.current) return;
    if (container.scrollTop > 40) return;
    void loadOlderMessages(conversation);
  }, [loadOlderMessages, selectedConversation]);

  // When the routes are missing we cannot know whether the user has a nick,
  // so skip the "connect Zalo" takeover — it would be advice that fixes
  // nothing — and let the normal empty inbox render under the banner.
  // Also skipped while viewing other members' inboxes: the admin's own
  // (lack of) nicks is irrelevant there.
  const hasNoAccount = shouldShowNoZaloAccount({
    isViewingOthers,
    inboxUnavailable,
    accountsLoading,
    accountsError,
    conversationsLoading,
    conversationsError,
    accountCount: accounts.length,
    conversationCount: conversations.length,
  });

  const otherMembers = useMemo(
    () => (org?.role === "ADMIN" ? org.members.filter((member) => member.userId !== user?.id) : []),
    [org, user?.id],
  );

  const viewingMembers = useMemo(
    () => otherMembers.filter((member) => viewAsUserIds.includes(member.userId)),
    [otherMembers, viewAsUserIds],
  );

  return (
    <DashboardShell
      platform="zalo"
      activeItem="zalo-inbox"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="Tìm hội thoại hoặc nhóm"
      mobileTitle="Tin nhắn"
      navBadges={{ "zalo-inbox": unreadTotal }}
    >
      <main
        ref={viewportRef}
        className={`${inboxStyles.surface} flex h-[calc(var(--chat-viewport-height,100dvh)-72px)] min-h-0 w-full min-w-0 flex-col overflow-hidden`}
      >
        {viewingMembers.length > 0 && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[12px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100 sm:px-6"
          >
            <AlertIcon className="h-4 w-4 shrink-0" />
            Đang xem hộp thư Zalo của{" "}
            {viewingMembers.map((member) => member.username ?? member.userId).join(", ")}.
          </div>
        )}

        {(accountsError ||
          conversationsError ||
          inboxError ||
          syncSummary ||
          inboxUnavailable ||
          (!accountsLoading && !accountsError && disconnectedAccounts.length > 0 && !isViewingOthers)) && (
          <div className="shrink-0 space-y-2 border-b border-[#E5EBF5] bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#111827] sm:px-6">
            {inboxUnavailable && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Máy chủ chưa có API inbox Zalo — hãy build lại và khởi động lại backend. Đây không
                  phải lỗi dữ liệu: hộp thư rỗng bên dưới chỉ là trạng thái tạm.
                </span>
              </div>
            )}
            {accountsError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>Không tải được danh sách tài khoản Zalo: {accountsError}</span>
              </div>
            )}
            {conversationsError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>Không tải được danh sách hội thoại Zalo: {conversationsError}</span>
              </div>
            )}
            {inboxError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                {inboxError}
              </div>
            )}
            {!accountsLoading &&
              !accountsError &&
              disconnectedAccounts.length > 0 &&
              !isViewingOthers && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {disconnectedAccounts.length === accounts.length
                    ? "Tất cả tài khoản Zalo đang mất kết nối."
                    : `${disconnectedAccounts.length} tài khoản Zalo đang mất kết nối.`}{" "}
                  Dữ liệu đã đồng bộ vẫn được giữ nguyên; hãy vào trang Tích hợp để kết nối lại thủ công.
                </span>
              </div>
            )}
            {syncSummary && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] leading-5 text-[#1D4ED8] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200"
              >
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{syncSummary}</span>
              </div>
            )}
          </div>
        )}

        {hasNoAccount ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            {otherMembers.length > 0 && (
              <div className="mb-2 flex items-center gap-2">
                <label className="text-[11.5px] font-semibold text-[#52627A] dark:text-slate-400">
                  Xem hộp thư:
                </label>
                <MemberFilterDropdown
                  members={otherMembers}
                  selectedUserIds={viewAsUserIds}
                  onChange={setViewAsUserIds}
                />
              </div>
            )}
            <InboxIcon className="h-10 w-10 text-[#B8C4D9] dark:text-slate-600" />
            <p className="text-sm font-semibold text-[#17243D] dark:text-slate-100">
              Chưa kết nối tài khoản Zalo.
            </p>
            <p className="max-w-md text-[13px] leading-5 text-[#71819A] dark:text-slate-400">
              Kết nối một hoặc nhiều nick Zalo cá nhân để bắt đầu nhận tin nhắn tại đây.
            </p>
            <Link
              href="/workspace/zalo/integrations"
              className="mt-1 inline-flex h-11 items-center gap-2 rounded-xl bg-[#0068FF] px-5 text-[13px] font-semibold text-white transition hover:bg-[#0059DB]"
            >
              <LinkIcon className="h-[17px] w-[17px]" />
              Kết nối Zalo
            </Link>
          </div>
        ) : (
          <div
            className={`${inboxStyles.layout} relative min-h-0 min-w-0 flex-1 overflow-hidden`}
            data-details-open={Boolean(selectedConversation && (detailsOpen || threadSearchOpen || toolsConversationId === selectedConversation.conversationId))}
          >
            {/* Cột 1: danh sách hội thoại */}
            <section
              className={`${inboxStyles.conversations} min-h-0 min-w-0 flex-col border-b border-[#E5EBF5] bg-white dark:border-slate-800 dark:bg-[#111827] lg:flex lg:border-b-0 lg:border-r ${
                mobileView === "chat" ? "hidden" : "flex"
              }`}
            >
              {(otherMembers.length > 0 ||
                availableTags.length > 0 ||
                connectedAccounts.length > 1) && (
                <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-[#E5EBF5] px-4 py-2 dark:border-slate-800">
                  {otherMembers.length > 0 && (
                    <>
                      <label className="text-[11.5px] font-semibold text-[#52627A] dark:text-slate-400">
                        Xem hộp thư:
                      </label>
                      <MemberFilterDropdown
                        members={otherMembers}
                        selectedUserIds={viewAsUserIds}
                        onChange={setViewAsUserIds}
                      />
                    </>
                  )}
                  {(availableTags.length > 0 || connectedAccounts.length > 1) && (
                    <div ref={filterMenuRef} className="relative shrink-0">
                      <button
                        ref={filterMenuButtonRef}
                        type="button"
                        aria-haspopup="true"
                        aria-expanded={filterMenuOpen}
                        onClick={() => setFilterMenuOpen((value) => !value)}
                        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                          activeFilterCount > 0
                            ? "border-blue-300 bg-blue-50 text-[#2563EB] dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
                            : "border-[#DCE4F0] text-[#355071] hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
                        }`}
                      >
                        <FilterIcon className="h-3.5 w-3.5" />
                        Bộ lọc
                        {activeFilterCount > 0 && (
                          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0068FF] px-1 text-[10px] font-bold text-white">
                            {activeFilterCount}
                          </span>
                        )}
                        <ChevronDownIcon className="h-3.5 w-3.5" />
                      </button>

                      {filterMenuOpen && (
                        <AnchoredPopover anchorRef={filterMenuButtonRef} width={288} placement="bottom" align="start" className={`${inboxStyles.popover} overflow-y-auto rounded-xl border border-[#E5EBF5] bg-white p-3 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]`}>
                          {connectedAccounts.length > 1 && (
                            <div className="mb-3">
                              <p className="mb-1.5 text-[11px] font-semibold text-[#52627A] dark:text-slate-400">
                                Hộp thư
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setAccountFilter(null)}
                                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                    accountFilter === null
                                      ? "bg-[#0068FF] text-white"
                                      : "bg-[#F1F5FB] text-[#52627A] hover:bg-[#E6EDF8] dark:bg-slate-800 dark:text-slate-300"
                                  }`}
                                >
                                  Mọi nick
                                </button>
                                {connectedAccounts.map((account) => (
                                  <button
                                    key={account.accountId}
                                    type="button"
                                    onClick={() => setAccountFilter(account.accountId)}
                                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                      accountFilter === account.accountId
                                        ? "bg-[#0068FF] text-white"
                                        : "bg-[#F1F5FB] text-[#52627A] hover:bg-[#E6EDF8] dark:bg-slate-800 dark:text-slate-300"
                                    }`}
                                  >
                                    {account.displayName ?? "Nick Zalo"}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="mb-3">
                            <p className="mb-1.5 text-[11px] font-semibold text-[#52627A] dark:text-slate-400">
                              Thời gian
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {DATE_FILTER_PRESETS.map((preset) => (
                                <button
                                  key={preset.value}
                                  type="button"
                                  onClick={() => setDatePreset(preset.value)}
                                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                    datePreset === preset.value
                                      ? "bg-[#0068FF] text-white"
                                      : "bg-[#F1F5FB] text-[#52627A] hover:bg-[#E6EDF8] dark:bg-slate-800 dark:text-slate-300"
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                            {datePreset === "custom" && (
                              <div className="mt-2 flex items-center gap-1.5">
                                <input
                                  type="date"
                                  value={customDateFrom}
                                  onChange={(event) => setCustomDateFrom(event.target.value)}
                                  max={customDateTo || undefined}
                                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11.5px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                                <span className="text-[11px] text-[#8290A8]">đến</span>
                                <input
                                  type="date"
                                  value={customDateTo}
                                  onChange={(event) => setCustomDateTo(event.target.value)}
                                  min={customDateFrom || undefined}
                                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11.5px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            )}
                          </div>

                          {availableTags.length > 0 && (
                            <div>
                              <p className="mb-1.5 text-[11px] font-semibold text-[#52627A] dark:text-slate-400">
                                Tag
                              </p>
                              <div className="flex flex-col gap-0.5">
                                {availableTags.map((tag) => {
                                  const checked = tagFilters.includes(tag.id);
                                  return (
                                    <label
                                      key={tag.id}
                                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-[12px] text-[#31435F] transition hover:bg-[#F5F7FB] dark:text-slate-200 dark:hover:bg-white/5"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setTagFilters((current) =>
                                            checked
                                              ? current.filter((id) => id !== tag.id)
                                              : [...current, tag.id],
                                          )
                                        }
                                        className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#2563EB] focus:ring-blue-500/30 dark:border-slate-600"
                                      />
                                      <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: tag.color }}
                                      />
                                      <span className="truncate">{tag.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {activeFilterCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setAccountFilter(null);
                                setTagFilters([]);
                                setDatePreset("all");
                                setCustomDateFrom("");
                                setCustomDateTo("");
                              }}
                              className="mt-3 flex h-8 w-full items-center justify-center rounded-lg border border-[#DCE4F0] text-[11.5px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </AnchoredPopover>
                      )}
                    </div>
                  )}
                </div>
              )}

              <ZaloInboxContactTools
                query={query}
                onQueryChange={setQuery}
                accounts={accounts}
                conversations={zaloToolConversations}
                preferredAccountId={accountFilter}
                readOnly={isViewingOthers}
                onOpenConversation={openSyncedConversation}
                onStartConversation={(contact) =>
                  openDirectChat(contact.accountId, contact.userId, contact.displayName)
                }
              />

              <div className={`${inboxStyles.listTabs} relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E5EBF5] px-4 py-3 dark:border-slate-800`}>
                <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#F5F7FB] p-1 text-[12px] font-semibold dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setFilter("all")}
                    aria-pressed={filter === "all"}
                    className={`rounded-md px-3 py-1.5 transition ${
                      filter === "all"
                        ? "bg-white text-[#0068FF] shadow-sm dark:bg-slate-700 dark:text-blue-300"
                        : "text-[#71819A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    Tất cả
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter("unread")}
                    aria-pressed={filter === "unread"}
                    title={`${unreadTotal} tin nhắn chưa đọc trong ${conversations.filter((item) => item.unreadCount > 0).length} hội thoại thuộc phạm vi đang xem`}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                      filter === "unread"
                        ? "bg-white text-[#0068FF] shadow-sm dark:bg-slate-700 dark:text-blue-300"
                        : "text-[#71819A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    Chưa đọc
                    {unreadTotal > 0 && (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0068FF] px-1 text-[10px] font-bold text-white">
                        {unreadTotal}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter("important")}
                    aria-pressed={filter === "important"}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                      filter === "important"
                        ? "bg-white text-[#0068FF] shadow-sm dark:bg-slate-700 dark:text-blue-300"
                        : "text-[#71819A] hover:text-[#17243D] dark:text-slate-400 dark:hover:text-slate-100"
                    }`}
                  >
                    Quan trọng
                    {importantCount > 0 && (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0068FF] px-1 text-[10px] font-bold text-white">
                        {importantCount}
                      </span>
                    )}
                  </button>
                </div>

                <div ref={moreMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((value) => !value)}
                    title="Thêm thao tác"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    aria-label="Thêm thao tác"
                    className={`flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-[#F1F5FB] dark:hover:bg-white/5 ${
                      moreMenuOpen
                        ? "bg-[#F1F5FB] text-[#17243D] dark:bg-white/5 dark:text-slate-100"
                        : "text-[#355071] dark:text-slate-300"
                    }`}
                  >
                    <MoreIcon className="h-4 w-4" />
                  </button>

                  {moreMenuOpen && (
                    <AnchoredPopover anchorRef={moreMenuRef} width={240} placement="bottom" align="end"
                      role="menu"
                      className={`${inboxStyles.popover} overflow-hidden rounded-xl border border-[#E5EBF5] bg-white p-1.5 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]`}
                    >
                      {!isViewingOthers && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handleSync();
                          }}
                          disabled={syncing || inboxUnavailable}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] disabled:cursor-wait disabled:opacity-60 dark:text-slate-100 dark:hover:bg-white/5"
                        >
                          <DownloadIcon
                            className={`h-3.5 w-3.5 ${syncing ? "animate-pulse" : ""}`}
                          />
                          {syncing ? "Đang đồng bộ..." : "Đồng bộ"}
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void loadAccounts();
                          void loadConversations({ silent: true });
                        }}
                        disabled={refreshing || accountsLoading}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] disabled:opacity-60 dark:text-slate-100 dark:hover:bg-white/5"
                      >
                        <RefreshIcon
                          className={`h-3.5 w-3.5 ${refreshing || accountsLoading ? "animate-spin" : ""}`}
                        />
                        Tải lại danh sách
                      </button>
                      {!isViewingOthers && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setContactSearchAccountId(accountFilter);
                            setContactSearchOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F5F7FB] dark:text-slate-100 dark:hover:bg-white/5"
                        >
                          <Search className="h-3.5 w-3.5" />
                          Tìm theo SĐT & nhắn tin
                        </button>
                      )}
                      <div className="my-1 h-px bg-[#EDF1F7] dark:bg-slate-800" />
                      <p className="px-2.5 py-1.5 text-[11px] text-[#8290A8] dark:text-slate-500">
                        {lastSyncedAt
                          ? `Đồng bộ lần cuối: ${formatDate(lastSyncedAt.toISOString())}`
                          : "Chưa đồng bộ lần nào"}
                      </p>
                    </AnchoredPopover>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E5EBF5] px-4 py-1.5 text-[11px] text-[#8290A8] dark:border-slate-800 dark:text-slate-500">
                <span>
                  {lastSyncedAt
                    ? `Đồng bộ lần cuối: ${formatDate(lastSyncedAt.toISOString())}`
                    : "Chưa đồng bộ lần nào"}
                </span>
                {!isViewingOthers && (
                  <span
                    className={
                      realtimeConnected
                        ? "font-medium text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }
                  >
                    {realtimeConnected
                      ? `Realtime${lastRealtimeLatencyMs === null ? "" : ` · ${lastRealtimeLatencyMs} ms`}`
                      : "Polling dự phòng"}
                  </span>
                )}
              </div>

              {newArrivalCount > 0 && (
                <button
                  type="button"
                  onClick={() => setNewArrivalCount(0)}
                  className="flex shrink-0 items-center justify-center gap-2 border-b border-[#0068FF]/15 bg-[#0068FF]/[0.07] px-4 py-2 text-[12.5px] font-semibold text-[#0054D1] transition hover:bg-[#0068FF]/[0.12] dark:border-[#0068FF]/25 dark:bg-[#0068FF]/10 dark:text-[#8DBBFF] dark:hover:bg-[#0068FF]/15"
                >
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#0068FF]" aria-hidden="true" />
                  {newArrivalCount} người nhắn tin mới — nhấn để đánh dấu đã xem
                </button>
              )}

              <div
                ref={conversationListRef}
                onScroll={handleConversationListScroll}
                className="min-h-0 flex-1 overflow-y-auto"
              >
                {initialInboxLoading && conversations.length === 0 && (
                  <div className="space-y-1 p-3">
                    {[1, 2, 3, 4, 5].map((key) => (
                      <div key={key} className="flex gap-3 rounded-xl p-3">
                        <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-slate-200 dark:bg-slate-700" />
                        <div className="min-w-0 flex-1 space-y-2 py-0.5">
                          <div className="h-3 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                          <div className="h-3 w-full animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!initialInboxLoading &&
                  conversations.length === 0 &&
                  (accountsError || conversationsError) && (
                    <div className="flex flex-col items-center gap-2 p-8 text-center">
                      <AlertIcon className="h-8 w-8 text-red-400 dark:text-red-500" />
                      <p className="text-sm text-[#71819A] dark:text-slate-400">
                        Không thể tải đầy đủ dữ liệu Inbox Zalo. Hãy thử tải lại danh sách.
                      </p>
                    </div>
                  )}

                {!initialInboxLoading &&
                  !filterFetchLoading &&
                  !accountsError &&
                  !conversationsError &&
                  filteredConversations.length === 0 && (
                  <div className="flex flex-col items-center gap-2 p-8 text-center">
                    <InboxIcon className="h-8 w-8 text-[#B8C4D9] dark:text-slate-600" />
                    <p className="text-sm text-[#71819A] dark:text-slate-400">
                      {conversations.length === 0
                        ? "Chưa có hội thoại nào."
                        : "Chưa tìm thấy hội thoại phù hợp."}
                    </p>
                    {conversations.length === 0 &&
                      !inboxUnavailable &&
                      !isViewingOthers &&
                      connectedAccounts.length > 0 && (
                      <>
                        <p className="max-w-[260px] text-[12px] leading-5 text-[#8290A8] dark:text-slate-500">
                          Nhấn Đồng bộ để tải hội thoại và lịch sử tin nhắn từ Zalo, gồm cả chat 1-1
                          và nhóm.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleSync()}
                          disabled={syncing || connectedAccounts.length === 0}
                          className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0068FF] px-4 text-[12px] font-semibold text-white transition hover:bg-[#0059DB] disabled:cursor-wait disabled:opacity-65"
                        >
                          <DownloadIcon className="h-3.5 w-3.5" />
                          {syncing ? "Đang đồng bộ..." : "Đồng bộ ngay"}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {filteredConversations.map((conversation) => {
                  const active =
                    selectedConversation?.conversationId === conversation.conversationId;
                  const isUnread = conversation.unreadCount > 0;
                  const pinned = Boolean(conversation.pinnedAt);
                  const important = importantIds.has(conversation.conversationId);
                  const name = conversationDisplayName(conversation);

                  return (
                    // A row, not a button: the pin is its own control, and a
                    // button inside a button is invalid markup.
                    <div
                      key={conversation.conversationId}
                      data-active={active}
                      className={`${inboxStyles.conversationRow} group relative flex items-start border-b border-[#F1F4F9] transition dark:border-slate-800/70 ${
                        active
                          ? "bg-[#EDF4FF] dark:bg-blue-500/10"
                          : "hover:bg-[#F7F9FE] dark:hover:bg-white/5"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void selectConversation(conversation)}
                        className={`${inboxStyles.conversationButton} flex w-full gap-3 p-3.5 text-left`}
                      >
                        <Avatar
                          name={name}
                          url={conversationAvatarUrl(conversation)}
                          fallbackUrl={conversationAvatarFallbackUrl(conversation)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-[13px] ${
                                isUnread
                                  ? "font-bold text-[#17243D] dark:text-white"
                                  : "font-medium text-[#354B6B] dark:text-slate-200"
                              }`}
                            >
                              {name}
                            </span>
                            <span className="shrink-0 text-[11px] text-[#8290A8] dark:text-slate-500">
                              {formatConversationTime(conversation.lastMessageAt)}
                            </span>
                          </span>
                          <span className="mt-0.5 flex items-center gap-1 pr-6">
                            <span
                              className={`min-w-0 flex-1 truncate text-[12px] ${
                                isUnread
                                  ? "font-semibold text-[#354B6B] dark:text-slate-200"
                                  : "text-[#71819A] dark:text-slate-400"
                              }`}
                            >
                              {conversationPreview(conversation)}
                            </span>
                            {important && (
                              <Star
                                className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400"
                                aria-label="Quan trọng"
                              />
                            )}
                          </span>
                          <span className={`${inboxStyles.rowMetadata} mt-1.5 flex flex-wrap items-center gap-1.5`}>
                            {conversation.viewedAsUserId && (
                              <span className="truncate rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                                {otherMembers.find(
                                  (member) => member.userId === conversation.viewedAsUserId,
                                )?.username ?? "Thành viên"}
                              </span>
                            )}
                            <span className="truncate rounded-full bg-[#E8F2FF] px-2 py-0.5 text-[10px] font-semibold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300">
                              {conversation.account.name ?? "Nick Zalo"}
                            </span>
                            {conversation.threadType === "GROUP" && (
                              <span className="rounded-full bg-[#F1F5FB] px-2 py-0.5 text-[10px] font-semibold text-[#52627A] dark:bg-slate-800 dark:text-slate-400">
                                Nhóm
                              </span>
                            )}
                            {conversation.tags.map((tag) => (
                              <span
                                key={tag.id}
                                className="truncate rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                                style={{ backgroundColor: tag.color }}
                              >
                                {tag.name}
                              </span>
                            ))}
                            {isUnread && (
                              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0068FF] px-1 text-[10px] font-bold text-white">
                                {conversation.unreadCount}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleTogglePin(conversation)}
                        aria-pressed={pinned}
                        title={pinned ? "Bỏ ghim hội thoại" : "Ghim hội thoại lên đầu"}
                        aria-label={pinned ? "Bỏ ghim hội thoại" : "Ghim hội thoại lên đầu"}
                        className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg transition ${
                          pinned
                            ? "text-[#F97316]"
                            : "text-[#B8C4D9] opacity-100 pointer-fine:opacity-0 hover:bg-[#F1F5FB] focus-visible:opacity-100 group-hover:opacity-100 dark:text-slate-600 dark:hover:bg-white/5"
                        }`}
                      >
                        <PinIcon className="h-4 w-4" filled={pinned} />
                      </button>
                    </div>
                  );
                })}

                {(loadingMoreConversations || filterFetchLoading) && (
                  <div className="flex items-center justify-center gap-2 p-3 text-[12px] text-[#8290A8] dark:text-slate-500">
                    <RefreshIcon className="h-3.5 w-3.5 animate-spin" />
                    Đang tải thêm hội thoại...
                  </div>
                )}
              </div>
            </section>

            {/* Cột 2: khung chat */}
            <section
              data-zalo-chat
              className={`${inboxStyles.chat} ${mobileView === "chat" && selectedConversation ? "flex" : "hidden lg:flex"} relative min-h-0 min-w-0 flex-col bg-[#F7F9FE] dark:bg-[#0B1120]`}
              onDragEnter={(event) => {
                if (!selectedConversation || isViewingOthers || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                dragDepthRef.current += 1;
                setIsDraggingFile(true);
              }}
              onDragOver={(event) => {
                if (!selectedConversation || isViewingOthers || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
              }}
              onDragLeave={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                if (dragDepthRef.current === 0) setIsDraggingFile(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                dragDepthRef.current = 0;
                setIsDraggingFile(false);
                if (!selectedConversation || isViewingOthers || !event.dataTransfer.files.length) return;
                queueZaloFiles(Array.from(event.dataTransfer.files));
              }}
            >
              {isDraggingFile && selectedConversation && !isViewingOthers && (
                <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center border-2 border-dashed border-[#0068FF] bg-[#0068FF]/5 backdrop-blur-sm">
                  <div className="rounded-2xl bg-white px-6 py-4 text-center shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:bg-slate-800">
                    <p className="text-sm font-semibold text-[#0068FF]">Thả tệp để đính kèm vào hội thoại</p>
                  </div>
                </div>
              )}
              {!selectedConversation ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                  <InboxIcon className="h-10 w-10 text-[#B8C4D9] dark:text-slate-600" />
                  <p className="text-sm text-[#71819A] dark:text-slate-400">
                    Xin chọn 1 hội thoại từ danh sách bên trái.
                  </p>
                </div>
              ) : (
                <>
                  <div className="min-h-0 max-h-[25%] shrink-0 overflow-y-auto overscroll-contain" aria-label="Thông tin và thẻ hội thoại">
                  <div className={`${inboxStyles.chatHeader} flex shrink-0 items-center gap-3 border-b border-[#E5EBF5] bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#111827]`}>
                    <button
                      type="button"
                      onClick={() => { setSelectedId(null); setDetailsOpen(false); setMobileView("list"); }}
                      title="Quay lại danh sách"
                      aria-label="Quay lại danh sách hội thoại"
                      className="-ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#52627A] transition hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5 lg:hidden"
                    >
                      <ChevronLeftIcon className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSenderTarget(null); setThreadSearchOpen(false); setToolsConversationId(null); setDetailsOpen(true); }}
                      aria-expanded={detailsOpen}
                      aria-label={`Mở thông tin ${conversationDisplayName(selectedConversation)}`}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none transition hover:bg-[#F7F9FC] focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:hover:bg-white/5"
                    >
                      <Avatar
                        name={conversationDisplayName(selectedConversation)}
                        url={conversationAvatarUrl(selectedConversation)}
                        fallbackUrl={conversationAvatarFallbackUrl(selectedConversation)}
                        size={9}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                          {conversationDisplayName(selectedConversation)}
                        </span>
                        <span className="block truncate text-[11px] text-[#71819A] dark:text-slate-400">
                          {selectedConversation.viewedAsUserId && (
                            <>
                              Hộp thư của{" "}
                              {otherMembers.find(
                                (member) => member.userId === selectedConversation.viewedAsUserId,
                              )?.username ?? "thành viên"}{" "}
                              ·{" "}
                            </>
                          )}
                          Qua nick {selectedConversation.account.name ?? "Zalo"}
                          {selectedConversation.account.status !== "connected" &&
                            ` · ${accountStatusLabel(selectedConversation.account.status).toLowerCase()}`}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleImportant(selectedConversation.conversationId)}
                      title={
                        importantIds.has(selectedConversation.conversationId)
                          ? "Bỏ đánh dấu quan trọng"
                          : "Đánh dấu quan trọng"
                      }
                      aria-pressed={importantIds.has(selectedConversation.conversationId)}
                      aria-label="Đánh dấu quan trọng"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition hover:bg-[#F1F5FB] dark:hover:bg-white/5 ${
                        importantIds.has(selectedConversation.conversationId)
                          ? "text-amber-500"
                          : "text-[#52627A] dark:text-slate-300"
                      }`}
                    >
                      <Star
                        className="h-4.5 w-4.5"
                        fill={importantIds.has(selectedConversation.conversationId) ? "currentColor" : "none"}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleResolved(selectedConversation.conversationId)}
                      title={
                        resolvedIds.has(selectedConversation.conversationId)
                          ? "Bỏ đánh dấu đã xử lý"
                          : "Đánh dấu đã xử lý"
                      }
                      aria-pressed={resolvedIds.has(selectedConversation.conversationId)}
                      aria-label="Đánh dấu đã xử lý"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition hover:bg-[#F1F5FB] dark:hover:bg-white/5 ${
                        resolvedIds.has(selectedConversation.conversationId)
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-[#52627A] dark:text-slate-300"
                      }`}
                    >
                      <CheckCircle2 className="h-4.5 w-4.5" />
                    </button>
                    {selectedConversation.threadType === "GROUP" && !isViewingOthers && (
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setAddMemberOpen((value) => !value);
                          }}
                          title="Thêm thành viên"
                          aria-label="Thêm thành viên"
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52627A] transition hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5"
                        >
                          <UserPlusIcon className="h-4.5 w-4.5" />
                        </button>
                        {addMemberOpen && (
                          <ZaloAddMembersDialog
                            key={selectedConversation.conversationId}
                            conversationId={selectedConversation.conversationId}
                            accountId={selectedConversation.account.accountId}
                            groupId={selectedConversation.threadId}
                            onClose={() => setAddMemberOpen(false)}
                            onAdded={() => {
                              void apiFetch<GroupMembersResponse>(`inbox/zalo/conversations/${encodeURIComponent(selectedConversation.conversationId)}/members`)
                                .then(setMembersResult).catch(() => {});
                            }}
                          />
                        )}
                      </div>
                    )}
                    {!isViewingOthers && <button type="button" className={inboxStyles.headerButton} title="Quản lý hội thoại" aria-label="Quản lý hội thoại" aria-pressed={toolsConversationId === selectedConversation.conversationId} onClick={() => { setToolsTab("home"); setThreadSearchOpen(false); setDetailsOpen(false); setToolsConversationId(previous => previous === selectedConversation.conversationId ? null : selectedConversation.conversationId); }}><Settings2 size={20} strokeWidth={1.7} /></button>}
                    <button type="button" className={inboxStyles.headerButton} title="Tìm trong hội thoại" aria-label="Tìm trong hội thoại" aria-pressed={threadSearchOpen} onClick={() => { setToolsConversationId(null); setDetailsOpen(false); setThreadSearchOpen(value => !value); }}><Search size={21} strokeWidth={1.7} /></button>
                    <button type="button" className={inboxStyles.headerButton} title="Thông tin hội thoại" aria-label="Thông tin hội thoại" aria-pressed={detailsOpen} onClick={() => { setSenderTarget(null); setThreadSearchOpen(false); setToolsConversationId(null); setDetailsOpen(value => !value); }}><PanelRight size={22} strokeWidth={1.7} /></button>
                  </div>


                  <div
                    ref={tagBarRef}
                    className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#E5EBF5] bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-[#111827]"
                  >
                      {selectedConversation.tags.map((tag) => (
                        <span
                          key={tag.id}
                          className="relative inline-flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2 text-[10px] font-semibold text-white"
                          style={{ backgroundColor: tag.color }}
                        >
                          <button
                            type="button"
                            onClick={(event) => {
                              colorPickerAnchorRef.current = event.currentTarget;
                              setColorPickerTagId((current) =>
                                current === tag.id ? null : tag.id,
                              );
                            }}
                            disabled={tagBusy}
                            title="Đổi màu tag"
                            aria-label={`Đổi màu tag ${tag.name}`}
                            aria-haspopup="true"
                            aria-expanded={colorPickerTagId === tag.id}
                            className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ring-white/60 transition hover:ring-white"
                          />
                          {tag.name}
                          <button
                            type="button"
                            onClick={() =>
                              void applyConversationTags(
                                selectedConversation.conversationId,
                                selectedConversation.tags
                                  .filter((item) => item.id !== tag.id)
                                  .map((item) => item.id),
                              )
                            }
                            disabled={tagBusy}
                            aria-label={`Bỏ tag ${tag.name}`}
                            className="rounded-full hover:bg-black/15"
                          >
                            <CloseIcon className="h-2.5 w-2.5" />
                          </button>

                          {colorPickerTagId === tag.id && (
                            <AnchoredPopover anchorRef={colorPickerAnchorRef} width={160} placement="bottom" align="start"
                              role="menu"
                              className={`${inboxStyles.popover} rounded-xl border border-[#E5EBF5] bg-white p-2 shadow-[0_12px_32px_rgba(28,56,104,0.14)] dark:border-slate-700 dark:bg-[#111827]`}
                            >
                              <div className="grid grid-cols-4 gap-1.5">
                                {TAG_COLOR_SWATCHES.map((swatch) => (
                                  <button
                                    key={swatch}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={tag.color.toLowerCase() === swatch.toLowerCase()}
                                    aria-label={swatch}
                                    onClick={() => void handleChangeTagColor(tag.id, swatch)}
                                    className="flex h-6 w-6 items-center justify-center rounded-full transition hover:scale-110"
                                    style={{ backgroundColor: swatch }}
                                  >
                                    {tag.color.toLowerCase() === swatch.toLowerCase() && (
                                      <CheckIcon className="h-3.5 w-3.5 text-white" />
                                    )}
                                  </button>
                                ))}
                              </div>
                              <div className="my-1.5 h-px bg-[#EDF1F7] dark:bg-slate-800" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleDeleteTag(tag)}
                                disabled={tagBusy}
                                className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-[11px] font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/10"
                              >
                                <TrashIcon className="h-3.5 w-3.5" />
                                Xoá tag
                              </button>
                            </AnchoredPopover>
                          )}
                        </span>
                      ))}
                      {tags
                        .filter(
                          (tag) => !selectedConversation.tags.some((item) => item.id === tag.id),
                        )
                        .map((tag) => (
                          <span
                            key={tag.id}
                            className="inline-flex items-center gap-0.5 rounded-full border border-dashed pl-2 pr-0.5 py-0.5 text-[10px] font-semibold transition"
                            style={{ borderColor: tag.color, color: tag.color }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                void applyConversationTags(
                                  selectedConversation.conversationId,
                                  [...selectedConversation.tags.map((item) => item.id), tag.id],
                                )
                              }
                              disabled={tagBusy}
                              className="transition hover:opacity-70"
                            >
                              + {tag.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTag(tag)}
                              disabled={tagBusy}
                              title="Xoá tag"
                              aria-label={`Xoá tag ${tag.name}`}
                              className="rounded-full p-0.5 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                            >
                              <TrashIcon className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        ))}
                      <input
                        type="text"
                        value={tagDraft}
                        onChange={(event) => setTagDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void handleCreateTag();
                        }}
                        placeholder="Tag mới..."
                        disabled={tagBusy}
                        className="h-6 w-24 rounded-full border border-[#DCE4F0] bg-transparent px-2.5 text-[10px] text-[#263956] outline-none transition focus:border-blue-400 dark:border-slate-700 dark:text-slate-100"
                      />
                  </div>

                  {!isViewingOthers && phaseAError && <p role="alert" className="bg-amber-50 px-4 py-1.5 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{phaseAError}</p>}
                  {!isViewingOthers && phaseA?.messagePin?.supported && <ZaloPinsBar key={`pins:${selectedConversation.conversationId}`} conversationId={selectedConversation.conversationId} accountId={selectedConversation.account.accountId} version={pinsVersion} onLoaded={setPinsState} onJump={(messageId) => void jumpToMessage(messageId)} />}
                  </div>
                  {phaseANotice && <p role="status" className="shrink-0 bg-blue-50 px-4 py-1.5 text-xs text-blue-700 dark:bg-slate-800 dark:text-blue-300">{phaseANotice}</p>}
                  <div
                    ref={messagesContainerRef}
                    tabIndex={0}
                    onScroll={() => void handleMessagesScroll()}
                    aria-label="Lịch sử tin nhắn"
                    className={`${inboxStyles.timeline} min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain`}
                  >
                    {!loadingOlder && !exhaustedThreads.has(selectedConversation.conversationId) && (
                      <div className="text-center"><button type="button" onClick={() => void loadOlderMessages(selectedConversation)} className="rounded-full border border-slate-200 px-3 py-1.5 text-[11px] text-slate-500 hover:bg-white/5 dark:border-slate-700 dark:text-slate-400">Tải tin nhắn cũ hơn</button></div>
                    )}
                    {loadingOlder && (
                      <p className="py-2 text-center text-[11px] text-[#8290A8] dark:text-slate-500">
                        Đang tải tin nhắn cũ hơn...
                      </p>
                    )}

                    {selectedConversation.messages.length === 0 && (
                      <p className="py-12 text-center text-sm text-[#71819A] dark:text-slate-400">
                        Hội thoại chưa có nội dung tin nhắn.
                      </p>
                    )}

                    {(() => {
                      const lastSelfMessageId = [...selectedConversation.messages]
                        .reverse()
                        .find((item) => item.isFromSelf)?.id;
                      const peerHasSeenLastMessage =
                        Boolean(lastSelfMessageId) &&
                        lastSelfMessageId === selectedConversation.peerSeenMessageId;
                      // Group chats: who has seen through this exact message
                      // so far — Zalo only reports "seen up through", so a
                      // member who saw an older message isn't shown here yet.
                      const groupSeenBy =
                        selectedConversation.threadType === "GROUP"
                          ? (selectedConversation.seenBy ?? []).filter(
                              (entry) => entry.seenMessageId === lastSelfMessageId,
                            )
                          : [];
                      return selectedConversation.messages.map((message) => (
                      <div
                        key={message.id}
                        id={`zalo-message-${message.messageId}`}
                        data-self={message.isFromSelf}
                        data-group={selectedConversation.threadType === "GROUP"}
                        data-media={Boolean(message.attachment) && !readableMessageText(message)}
                        tabIndex={-1}
                        className={`${inboxStyles.message} flex min-w-0 items-end gap-2 ${message.isFromSelf ? "justify-end" : "justify-start"}`}
                      >
                        {selectingMessages && !message.isFromSelf && !message.undoneAt && !message.pending && <input type="checkbox" aria-label={`Chọn tin nhắn ${message.messageId}`} checked={messageSelection?.ids.includes(message.messageId) ?? false} onChange={() => toggleMessageSelection(message.messageId)} className="h-5 w-5 shrink-0 self-center accent-blue-600" />}
                        {!message.isFromSelf && (
                          <button type="button"
                            disabled={selectedConversation.threadType === "GROUP" && !(message.senderId ?? message.from.id)}
                            aria-label={`Xem Profile ${senderDisplayName(message, selectedConversation)}`}
                            onClick={() => {
                              if (selectedConversation.threadType === "GROUP") openMemberProfile({
                                userId: message.senderId ?? message.from.id!, displayName: senderDisplayName(message, selectedConversation),
                                avatarUrl: message.senderAvatarUrl ?? message.from.avatarUrl ?? message.senderProfile?.avatarUrl ?? null,
                                sourceAccountId: selectedConversation.account.accountId,
                              });
                              else { setSenderTarget(null); setThreadSearchOpen(false); setToolsConversationId(null); setDetailsOpen(true); }
                            }} className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-blue-500">
                          <Avatar
                            name={senderDisplayName(message, selectedConversation)}
                            url={
                              selectedConversation.threadType === "USER"
                                ? conversationAvatarUrl(selectedConversation)
                                : message.senderAvatarUrl ?? message.from.avatarUrl ?? message.senderProfile?.avatarUrl ?? null
                            }
                            fallbackUrl={
                              selectedConversation.threadType === "USER"
                                ? conversationAvatarFallbackUrl(selectedConversation)
                                : null
                            }
                            size={9}
                          />
                          </button>
                        )}
                        <div className={`${inboxStyles.messageBody} min-w-0 ${selectingMessages ? "max-w-[calc(100%-8rem)]" : "max-w-[calc(100%-6rem)]"} sm:max-w-[80%] [overflow-wrap:anywhere]`}>
                          <p
                            className={`${inboxStyles.senderName} mb-1 text-[11px] text-[#8290A8] dark:text-slate-500 ${
                              message.isFromSelf ? "text-right" : ""
                            }`}
                          >
                            <button type="button" disabled={selectedConversation.threadType === "GROUP" && !(message.senderId ?? message.from.id)}
                              onClick={() => {
                                if (selectedConversation.threadType === "GROUP") openMemberProfile({
                                  userId: message.senderId ?? message.from.id!, displayName: senderDisplayName(message, selectedConversation),
                                  avatarUrl: message.senderAvatarUrl ?? message.from.avatarUrl ?? message.senderProfile?.avatarUrl ?? null,
                                  sourceAccountId: selectedConversation.account.accountId,
                                });
                                else { setSenderTarget(null); setThreadSearchOpen(false); setToolsConversationId(null); setDetailsOpen(true); }
                              }} className="text-left hover:underline">
                              {senderDisplayName(message, selectedConversation)}
                            </button>
                          </p>
                          {message.undoneAt ? (
                            // Zalo treats a recalled message as withdrawn, so
                            // neither its text nor its attachment is shown —
                            // only that it existed.
                            <div
                              className={`rounded-2xl border border-dashed px-4 py-2.5 text-[13px] italic leading-6 ${
                                message.isFromSelf
                                  ? "rounded-br-sm border-[#9DC6FF] text-[#71819A] dark:border-slate-600 dark:text-slate-400"
                                  : "rounded-bl-sm border-[#DCE4F0] text-[#71819A] dark:border-slate-700 dark:text-slate-400"
                              }`}
                            >
                              Tin nhắn đã được thu hồi
                            </div>
                          ) : (
                            <ZaloMessageActions
                              message={message} conversationId={selectedConversation.conversationId}
                              accountId={selectedConversation.account.accountId} connected={Boolean(selectedConversation.account.connected)}
                              destinations={forwardDestinations} capabilities={phaseA} readOnly={isViewingOthers}
                              senderName={senderDisplayName(message, selectedConversation)}
                              pinned={pinsState.conversationId === selectedConversation.conversationId && pinsState.ids.includes(message.messageId)}
                              busy={sending || Boolean(message.pending)}
                              onReply={() => { setReplyTarget({ conversationId: selectedConversation.conversationId, message }); setSendError(null); focusComposer(); }}
                              onReaction={() => setReactionPickerFor(message.messageId)}
                              onSelect={() => toggleMessageSelection(message.messageId)}
                              onRecalled={onPhaseARecalled}
                              onPinsChanged={() => { if (selectedIdRef.current === selectedConversation.conversationId) setPinsVersion(value => value + 1); }}
                              onNotice={notice => { if (selectedIdRef.current === selectedConversation.conversationId) setPhaseANotice(notice); }}
                              onDone={focusComposer}
                              className={`${message.messageType === "chat.sticker" ? "" : inboxStyles.bubble} group/bubble relative text-[13px] leading-6 ${
                                message.pending || undoingId === message.messageId ? "opacity-60" : ""
                              } ${
                                message.messageType === "chat.sticker"
                                  ? "bg-transparent"
                                  : message.isFromSelf
                                    ? "rounded-2xl rounded-br-sm bg-[#0068FF] px-4 py-2.5 text-white"
                                    : "rounded-2xl rounded-bl-sm bg-white px-4 py-2.5 text-[#17243D] shadow-sm ring-1 ring-[#E5EBF5] dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700"
                              }`}
                            >
                              {message.quotedMessage && (
                                <button type="button" aria-label="Đi tới tin nhắn gốc được trích dẫn" disabled={!message.quotedMessage.msgId || Boolean(quoteJumpingId)} className="mb-2 block w-full rounded-lg border-l-2 border-current bg-black/5 p-2 text-left text-xs disabled:opacity-60" onClick={() => void jumpToQuotedMessage(message)}>
                                  <span className="block font-semibold">{quoteJumpingId === message.messageId ? "Đang tìm tin gốc…" : (() => { const original = selectedConversation.messages.find(item => item.id === String(message.quotedMessage?.msgId)); return original ? senderDisplayName(original,selectedConversation) : "Trích dẫn"; })()}</span>
                                  <span className="line-clamp-2">{typeof message.quotedMessage.content === "string" ? message.quotedMessage.content : message.quotedMessage.content?.title ?? "[Nội dung đính kèm]"}</span>
                                </button>
                              )}
                              {readableMessageText(message) && (
                                <p className="whitespace-pre-wrap break-words">
                                  {renderMessageText(message)}
                                </p>
                              )}
                              {message.messageType === "chat.voice" ? (
                                <ZaloVoicePlayer messageId={message.messageId} voice={message.voice} readOnly={isViewingOthers} />
                              ) : message.call ? (
                                <ZaloCallCard call={message.call} />
                              ) : message.attachment || zaloContactCard(message) ? (
                                <MessageAttachment
                                  messageId={message.messageId}
                                  readOnly={isViewingOthers}
                                  attachment={message.attachment}
                                  messageType={message.messageType}
                                  contactCard={zaloContactCard(message)}
                                  onMessageContact={messageContact}
                                  messagingContact={messagingContact}
                                />
                              ) : (
                                (!readableMessageText(message) ||
                                  message.messageType === "chat.sticker") && (
                                  <p className="whitespace-pre-wrap break-words opacity-70">
                                    {message.messageType === "chat.sticker"
                                      ? "[Sticker]"
                                      : "[Không có nội dung văn bản]"}
                                  </p>
                                )
                              )}
                              {readableMessageText(message) &&
                                messageLinks(message.message).map((url) => (
                                  <MessageLinkPreview
                                    key={url}
                                    url={url}
                                    isFromSelf={message.isFromSelf}
                                  />
                                ))}
                              {!message.isFromSelf && <time className={inboxStyles.bubbleTime} dateTime={message.sentAt} title={formatDate(message.sentAt)}>{formatMessageTime(message.sentAt)}</time>}
                              {reactionPickerFor === message.messageId && (
  <InboxDialog label="Thả cảm xúc Zalo" onClose={() => setReactionPickerFor(null)}>
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-7">
      {REACTION_OPTIONS.map(option => <button key={option.icon} type="button" title={option.label} aria-label={option.label} disabled={reactingId === message.messageId || !canAttemptSend(selectedConversation.account.status)} onClick={() => void handleReact(message, option.icon)} className="flex h-11 w-11 items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-slate-100 dark:hover:bg-slate-800">{option.emoji}</button>)}
    </div>
  </InboxDialog>
)}
{isViewingOthers && message.isFromSelf && <button type="button" onClick={() => void handleUndo(message)} disabled={undoingId === message.messageId} aria-label="Thu hồi tin nhắn" className="mt-1 rounded-lg p-2 text-xs">Thu hồi tin nhắn</button>}
                            </ZaloMessageActions>
                          )}
                          {message.reactions.length > 0 && (
                            <div
                              className={`mt-1 flex flex-wrap gap-1 ${
                                message.isFromSelf ? "justify-end" : "justify-start"
                              }`}
                            >
                              {groupReactions(message.reactions).map((group) => (
                                <button
                                  key={group.icon}
                                  type="button"
                                  title={
                                    group.includesSelf
                                      ? `${group.senderNames.join(", ")} · Bấm để bỏ cảm xúc`
                                      : `${group.senderNames.join(", ")} · Bấm để +1 cảm xúc này`
                                  }
                                  disabled={reactingId === message.messageId || !canAttemptSend(selectedConversation.account.status)}
                                  onClick={() => void handleReact(message, group.icon)}
                                  className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] transition hover:border-[#9DC6FF] hover:bg-[#EAF2FF] disabled:cursor-wait disabled:opacity-60 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/10 ${
                                    group.includesSelf
                                      ? "border-[#9DC6FF] bg-[#EAF2FF] dark:border-blue-500/50 dark:bg-blue-500/10"
                                      : "border-[#E5EBF5] bg-[#F7F9FC] dark:border-slate-700 dark:bg-slate-800"
                                  }`}
                                >
                                  <span>{emojiForReactionIcon(group.icon)}</span>
                                  <span>{group.count}</span>
                                </button>
                              ))}
                              {/* The chips above are tap-to-react, so who
                                  reacted is only in their title tooltip —
                                  invisible on touch devices. This gives an
                                  explicit, always-clickable way to see it. */}
                              <button
                                type="button"
                                title="Xem ai đã thả cảm xúc"
                                aria-label="Xem ai đã thả cảm xúc"
                                onClick={() => setReactionDetailsFor(message.messageId)}
                                className="inline-flex items-center justify-center rounded-full border border-[#E5EBF5] bg-[#F7F9FC] px-1.5 py-0.5 text-[11px] text-[#71819A] transition hover:border-[#9DC6FF] hover:text-[#17243D] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                              >
                                …
                              </button>
                              {reactionDetailsFor === message.messageId && (
                                <InboxDialog label="Người đã thả cảm xúc" onClose={() => setReactionDetailsFor(null)}>
                                  <div className="space-y-3">
                                    {groupReactions(message.reactions).map((group) => (
                                      <div key={group.icon}>
                                        <p className="mb-1 text-sm font-semibold">
                                          {emojiForReactionIcon(group.icon)} {group.count}
                                        </p>
                                        <ul className="space-y-0.5 text-sm text-slate-600 dark:text-slate-300">
                                          {group.senderNames.map((name, index) => (
                                            <li key={`${name}-${index}`}>{name}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    ))}
                                  </div>
                                </InboxDialog>
                              )}
                            </div>
                          )}
                          <p
                            className={`${inboxStyles.messageTime} mt-1 text-[10px] text-[#8290A8] dark:text-slate-500 ${
                              message.isFromSelf ? "text-right" : ""
                            }`}
                          >
                            {message.pending ? (
                              <span className="inline-flex items-center gap-1">
                                <RefreshIcon className="h-2.5 w-2.5 animate-spin" />
                                Đang gửi…
                              </span>
                            ) : undoingId === message.messageId ? (
                              <span className="inline-flex items-center gap-1">
                                <RefreshIcon className="h-2.5 w-2.5 animate-spin" />
                                Đang thu hồi…
                              </span>
                            ) : (
                              formatMessageTime(message.sentAt)
                            )}
                            {message.isFromSelf &&
                              message.id === lastSelfMessageId &&
                              selectedConversation.threadType !== "GROUP" &&
                              peerHasSeenLastMessage &&
                              " · Đã xem"}
                          </p>
                          {message.isFromSelf &&
                            message.id === lastSelfMessageId &&
                            groupSeenBy.length > 0 && (
                              <div className="mt-1 flex items-center justify-end gap-1">
                                <div className="flex -space-x-1.5">
                                  {groupSeenBy.slice(0, 5).map((entry) => (
                                    <SeenByAvatar key={entry.memberId} entry={entry} />
                                  ))}
                                </div>
                                <span
                                  className="text-[10px] text-[#8290A8] dark:text-slate-500"
                                  title={groupSeenBy
                                    .map((entry) => entry.name ?? "Thành viên")
                                    .join(", ")}
                                >
                                  Đã xem bởi{" "}
                                  {groupSeenBy.length <= 2
                                    ? groupSeenBy
                                        .map((entry) => entry.name ?? "Thành viên")
                                        .join(", ")
                                    : `${groupSeenBy.length} người`}
                                </span>
                              </div>
                            )}
                        </div>
                        {selectingMessages && message.isFromSelf && !message.undoneAt && !message.pending && <input type="checkbox" aria-label={`Chọn tin nhắn ${message.messageId}`} checked={messageSelection?.ids.includes(message.messageId) ?? false} onChange={() => toggleMessageSelection(message.messageId)} className="h-5 w-5 shrink-0 self-center accent-blue-600" />}
                      </div>
                      ));
                    })()}
                    <div ref={bottomRef} />
                  </div>

                  <>
                    {selectingMessages && <ZaloSelectionBar messages={selectedMessages}
                      onClose={() => { setMessageSelection(null); setBatchAction(null); }}
                      onCopy={() => { void navigator.clipboard.writeText(selectedMessages.map(message => message.message).join("\n\n")).then(() => setPhaseANotice("Đã sao chép các tin nhắn đã chọn.")).catch(() => setPhaseANotice("Trình duyệt chưa cho phép sao chép.")); }}
                      canForward={!isViewingOthers && Boolean(selectedConversation.account.connected) && selectedMessages.every(message => canForwardMessage(message, phaseA))}
                      canDelete={!isViewingOthers && Boolean(selectedConversation.account.connected) && Boolean(phaseA?.deleteOnlyMe?.supported)}
                      onForward={() => setBatchAction({conversationId:selectedConversation.conversationId,type:"forward",messages:selectedMessages})}
                      onDelete={() => setBatchAction({conversationId:selectedConversation.conversationId,type:"ONLY_ME",messages:selectedMessages})}/>}
                    {batchAction?.conversationId === selectedConversation.conversationId && batchAction.messages[0] && <ZaloMessageActions
                      key={`${selectedConversation.conversationId}:${batchAction.type}:${batchAction.messages.map(message=>message.messageId).join(",")}`}
                      message={batchAction.messages[0]} batchMessages={batchAction.messages} batchAction={batchAction.type}
                      conversationId={selectedConversation.conversationId} accountId={selectedConversation.account.accountId}
                      connected={Boolean(selectedConversation.account.connected)} destinations={forwardDestinations} capabilities={phaseA}
                      pinned={false} busy={sending} senderName={`${batchAction.messages.length} tin nhắn đã chọn`}
                      onReply={() => {}} onReaction={() => {}} onSelect={() => {}} onRecalled={onPhaseARecalled} onPinsChanged={() => {}}
                      onNotice={setPhaseANotice} onDone={focusComposer} onBatchClose={() => setBatchAction(null)}/>}
                    {replyTarget?.conversationId === selectedConversation.conversationId && (
                      <div className="flex shrink-0 items-center gap-3 border-t border-blue-200 bg-blue-50 px-4 py-2 text-xs dark:bg-slate-900">
                        <button type="button" aria-label="Đi tới tin nhắn đang trả lời" onClick={() => void jumpToMessage(replyTarget.message.messageId)} className="min-w-0 flex-1 border-l-2 border-blue-500 pl-2 text-left"><span className="block font-semibold">Trả lời {senderDisplayName(replyTarget.message, selectedConversation)}</span><span className="block truncate">{readableMessageText(replyTarget.message) || "[Nội dung đính kèm]"}</span></button>
                        <button type="button" disabled={sending} onClick={() => {setReplyTarget(null);focusComposer();}} aria-label="Hủy trả lời" className="p-2">✕</button>
                      </div>
                    )}
                    <ZaloChatComposer
                      onVoice={isViewingOthers ? undefined : () => { setToolsTab("voice"); setDetailsOpen(false); setThreadSearchOpen(false); setToolsConversationId(selectedConversation.conversationId); }}
                      conversationId={selectedConversation.conversationId}
                      accountId={selectedConversation.account.accountId}
                      onSent={() => { void refreshConversation(selectedConversation.conversationId); }}
                      composerRef={composerRef}
                      draft={draft}
                      onDraftChange={setDraft}
                      mentions={draftMentions}
                      onMentionsChange={setDraftMentions}
                      mentionCandidates={
                        selectedConversation.threadType === "GROUP" &&
                        membersResult?.conversationId === selectedConversation.conversationId
                          ? membersResult.members
                          : []
                      }
                      onSend={() => void handleSend()}
                      onFocus={() => {
                        if (
                          isViewingOthers ||
                          !needsManualReconnect(selectedConversation.account.status) ||
                          reconnectingAccountId === selectedConversation.account.accountId
                        ) {
                          return;
                        }
                        composerRef.current?.blur();
                        void handleReconnectAccount(selectedConversation.account.accountId);
                      }}
                      sending={sending || fileSendingConversationId === selectedConversation.conversationId}
                      sendError={sendError}
                      connected={selectedConversation.account.status === "connected"}
                      reconnecting={
                        selectedConversation.account.status === "reconnecting" ||
                        (!isViewingOthers && reconnectingAccountId === selectedConversation.account.accountId)
                      }
                      attachment={attachment}
                      attachmentPreviewUrl={attachmentPreview}
                      onRemoveAttachment={clearAttachment}
                      queuedFiles={fileQueues[selectedConversation.conversationId] ?? []}
                      onQueueFiles={queueZaloFiles}
                      onRemoveQueuedFile={removeQueuedFile}
                      onRetryFile={(id) => {
                        const entry = fileQueues[selectedConversation.conversationId]?.find((item) => item.id === id && item.status === "failed" && item.retryable);
                        if (entry) void sendFileEntries(selectedConversation, [entry]);
                      }}
                      onCheckFile={(id) => void checkFileStatus(selectedConversation, id)}
                      onSendFiles={() => void sendFileEntries(selectedConversation, (fileQueues[selectedConversation.conversationId] ?? []).filter((entry) => entry.status === "pending"))}
                      maxFiles={phaseA?.multiFileSend?.maxFiles ?? 0}
                      fileActionsDisabled={isViewingOthers}
                      stickerAccountId={selectedConversation.account.accountId}
                      stickerConversationId={selectedConversation.conversationId}
                      stickerDisabled={isViewingOthers}
                      onStickerSent={() => void refreshConversation(selectedConversation.conversationId)}
                      onStickerError={(notice) => {
                        if (selectedIdRef.current === selectedConversation.conversationId) setPhaseANotice(notice);
                      }}
                    />
                  </>
                </>
              )}
            </section>
            {selectedConversation && toolsConversationId === selectedConversation.conversationId && !threadSearchOpen && !isViewingOthers && (
                    <ZaloConversationTools
                      key={`tools:${selectedConversation.conversationId}:${toolsTab}`}
                      initialTab={toolsTab}
                      conversationId={selectedConversation.conversationId}
                      accountId={selectedConversation.account.accountId}
                      isGroup={selectedConversation.threadType === "GROUP"}
                      connected={Boolean(selectedConversation.account.connected)}
                      onClose={() => setToolsConversationId(null)}
                      onSearch={() => { setToolsConversationId(null); setThreadSearchOpen(true); setDetailsOpen(false); }}
                      onOpen={(conversationId, messageId) => {
                        setToolsConversationId(null);
                        setAccountFilter(null);
                        if (messageId) searchJumpRef.current = { conversationId, messageId };
                        setSelectedId(conversationId);
                        setMobileView("chat");
                        void refreshConversation(conversationId, undefined, true)
                          .catch(error => setInboxError(getZaloPersonalErrorMessage(error)));
                      }}
                      onChanged={() => {
                        void refreshConversation(selectedConversation.conversationId)
                          .catch(error => setInboxError(getZaloPersonalErrorMessage(error)));
                      }}
                    />
                  )}
            {threadSearchOpen && selectedConversation && (
                    <ZaloThreadSearch
                      key={`search:${selectedConversation.conversationId}`}
                      conversationId={selectedConversation.conversationId}
                      readOnly={isViewingOthers}
                      isGroup={selectedConversation.threadType === "GROUP"}
                      messages={selectedConversation.messages}
                      onJump={jumpToMessage}
                      onClose={() => { setThreadSearchOpen(false); focusComposer(); }}
                    />
                  )}
            {detailsOpen && !threadSearchOpen && toolsConversationId !== selectedConversation?.conversationId && selectedConversation && (
              <ConversationInfoPanel
                key={`${selectedConversation.conversationId}:${selectedConversation.viewedAsUserId ?? "self"}:${senderKey ?? "conversation"}`}
                conversation={selectedConversation}
                profile={
                  !isViewingOthers && profileState?.conversationId === selectedConversation.conversationId
                    ? profileState.data
                    : null
                }
                sender={activeSender}
                contactProfile={!isViewingOthers && senderResult?.key === senderKey ? senderResult?.data : null}
                groupMembers={membersResult?.conversationId === selectedConversation.conversationId ? membersResult : null}
                membersLoading={membersPendingId === selectedConversation.conversationId}
                onOpenMember={openMemberProfile}
                readOnly={isViewingOthers}
                onJump={(messageId) => void jumpToMessage(messageId)}
                onBack={() => setSenderTarget(null)}
                onTogglePin={() => void handleTogglePin(selectedConversation)}
                important={importantIds.has(selectedConversation.conversationId)}
                resolved={resolvedIds.has(selectedConversation.conversationId)}
                onToggleImportant={() => toggleImportant(selectedConversation.conversationId)}
                onToggleResolved={() => toggleResolved(selectedConversation.conversationId)}
                onSearch={() => { setDetailsOpen(false); setToolsConversationId(null); setThreadSearchOpen(true); }}
                onManage={() => { setToolsTab("home"); setDetailsOpen(false); setThreadSearchOpen(false); setToolsConversationId(selectedConversation.conversationId); }}
                onTool={tab => { setToolsTab(tab); setDetailsOpen(false); setThreadSearchOpen(false); setToolsConversationId(selectedConversation.conversationId); }}
                loading={activeSender ? !isViewingOthers && senderResult?.key !== senderKey : profileLoading}
                error={activeSender ? (isViewingOthers ? "Profile chưa được hỗ trợ trong chế độ chỉ xem." : senderResult?.key === senderKey ? senderResult.error : null) : profileError}
                onClose={() => { setDetailsOpen(false); focusComposer(); }}
              />
            )}
          </div>
        )}
      </main>

      {contactSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tìm theo số điện thoại & nhắn tin"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeContactSearch();
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E5EBF5] bg-white p-4 shadow-[0_24px_60px_rgba(15,35,70,0.22)] dark:border-slate-700 dark:bg-[#111827]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-[#17243D] dark:text-slate-100">
                Tìm theo số điện thoại & nhắn tin
              </h2>
              <button
                type="button"
                onClick={closeContactSearch}
                aria-label="Đóng"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B8C4D9] transition hover:bg-[#F1F5FB] hover:text-[#52627A] dark:hover:bg-white/5 dark:hover:text-slate-300"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            {accounts.length > 1 && (
              <select
                value={contactSearchAccountId ?? ""}
                onChange={(event) => setContactSearchAccountId(event.target.value || null)}
                className="mb-2 h-9 w-full rounded-lg border border-[#DCE4F0] bg-white px-2.5 text-[12px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">Nick mặc định (nick đầu tiên đang kết nối)</option>
                {accounts.map((account) => (
                  <option key={account.accountId} value={account.accountId} disabled={!account.connected}>
                    {account.displayName ?? "Zalo"}
                    {!account.connected ? " (đang mất kết nối)" : ""}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-2">
              <input
                type="tel"
                value={contactSearchPhone}
                onChange={(event) => setContactSearchPhone(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleContactSearch();
                }}
                placeholder="Số điện thoại Zalo"
                disabled={contactSearching}
                autoFocus
                className="h-9 flex-1 rounded-lg border border-[#DCE4F0] bg-white px-3 text-[12px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleContactSearch()}
                disabled={contactSearching}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0068FF] px-3 text-[12px] font-semibold text-white transition hover:bg-[#0054D1] disabled:cursor-wait disabled:opacity-70"
              >
                <Search className="h-3.5 w-3.5" />
                {contactSearching ? "Đang tìm..." : "Tìm"}
              </button>
            </div>

            {contactSearchError && (
              <p className="mt-2 text-[11.5px] text-red-600 dark:text-red-300">{contactSearchError}</p>
            )}

            {contactSearchResult && (
              <div className="mt-3 rounded-xl border border-[#E5EBF5] p-3 dark:border-slate-700">
                <div className="flex items-center gap-2.5">
                  <Avatar
                    name={contactSearchResult.displayName ?? "?"}
                    url={contactSearchResult.avatarUrl}
                    size={9}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                      {contactSearchResult.displayName ?? "Người dùng Zalo"}
                    </p>
                    <p className="text-[11px] text-[#8290A8] dark:text-slate-500">
                      {contactSearchResult.isFriend
                        ? "Đã là bạn bè"
                        : contactSearchResult.isRequested
                          ? "Đã gửi lời mời kết bạn"
                          : contactSearchResult.isRequesting
                            ? "Người này đã gửi lời mời cho bạn"
                            : "Chưa kết bạn — vẫn nhắn tin được"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleMessageSearchResult()}
                  disabled={openingDirectChat}
                  className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0068FF] text-[12px] font-semibold text-white transition hover:bg-[#0054D1] disabled:cursor-wait disabled:opacity-70"
                >
                  <MessageIcon className="h-3.5 w-3.5" />
                  {openingDirectChat ? "Đang mở hội thoại..." : "Nhắn tin"}
                </button>

                {!contactSearchResult.isFriend && !contactSearchResult.isRequested && (
                  <>
                    <textarea
                      value={friendRequestMessage}
                      onChange={(event) => setFriendRequestMessage(event.target.value)}
                      placeholder="Lời nhắn kèm lời mời kết bạn (không bắt buộc)"
                      rows={2}
                      disabled={sendingFriendRequest}
                      className="mt-2.5 w-full resize-none rounded-lg border border-[#DCE4F0] bg-white px-2.5 py-2 text-[12px] text-[#263956] outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendFriendRequest()}
                      disabled={sendingFriendRequest}
                      className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#0068FF] text-[12px] font-semibold text-[#0068FF] transition hover:bg-[#EAF2FF] disabled:cursor-wait disabled:opacity-70 dark:hover:bg-white/5"
                    >
                      <UserPlusIcon className="h-3.5 w-3.5" />
                      {sendingFriendRequest ? "Đang gửi..." : "Kết bạn"}
                    </button>
                  </>
                )}

                {friendRequestFeedback && (
                  <p className="mt-2 text-[11.5px] text-[#354B6B] dark:text-slate-300">
                    {friendRequestFeedback}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
