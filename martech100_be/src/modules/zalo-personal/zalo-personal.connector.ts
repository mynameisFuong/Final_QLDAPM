import { NotImplementedException } from '@nestjs/common';
import type { GetAllFriendsResponse } from 'zca-js';

export const ZALO_PERSONAL_CONNECTOR = Symbol('ZALO_PERSONAL_CONNECTOR');
/** Application batch cap; the provider may enforce a lower account/group limit. */
export const ZALO_GROUP_MAX_MEMBERS_PER_REQUEST = 50;

export type ZaloPersonalConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'WAITING_FOR_QR_SCAN'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'EXPIRED'
  | 'ERROR'
  | 'AUTH_REQUIRED';

export type ZaloThreadKind = 'USER' | 'GROUP';

export interface ZaloPersonalReceiptEvent {
  userId: string;
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
  providerMessageId: string;
  recipientIds: string[];
  kind: 'DELIVERED' | 'SEEN';
}

export type ZaloGroupMutation =
  | { action: 'CREATE'; name: string; memberIds: string[] }
  | {
      action: 'ADD' | 'REMOVE' | 'GRANT_ADMIN' | 'REVOKE_ADMIN';
      groupId: string;
      memberIds: string[];
    }
  | { action: 'RENAME'; groupId: string; name: string }
  | {
      action: 'AVATAR';
      groupId: string;
      image: Buffer;
      width: number;
      height: number;
    };
export type ZaloGroupMutationResult = {
  groupId: string;
  succeededMemberIds: string[];
  failedMemberIds: string[];
};

export interface ZaloPersonalConnectionChallenge {
  connectionId: string;
  status: 'waiting_for_qr_scan';
  qrCode: string;
  expiresAt: string;
}

/**
 * One chat message the live session delivered, already flattened out of the
 * connector library's own shape so nothing downstream has to know about
 * zca-js.
 */
export interface ZaloPersonalIncomingMessage {
  userId: string;
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
  messageId: string;
  /** Zalo's client-side id for the same message; needed to recall it. */
  clientMessageId: string | null;
  senderId: string | null;
  senderName: string | null;
  /** True when our own nick sent it (including from the user's phone). */
  isSelf: boolean;
  messageType: string | null;
  body: string | null;
  /** Non-text payload (photo, file, sticker, card), or null for plain text. */
  attachment: unknown;
  sentAt: Date;
  /** Local clock at the first zca-js callback, before any DB work. */
  receivedAt: Date;
  quoteData?: unknown;
  quotedMessage?: unknown;
  /** @mentions inside `body` — group threads only; absent/empty otherwise. */
  mentions?: ZaloPersonalMention[];
}

/**
 * A message being recalled ("thu hồi").
 *
 * `messageId` is the id of the message that was recalled — taken from the
 * undo payload's `globalMsgId`, NOT from the undo notification's own msgId.
 */
export interface ZaloPersonalUndoEvent {
  userId: string;
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
  messageId: string;
  clientMessageId: string | null;
  isSelf: boolean;
  undoneAt: Date;
}

export interface ZaloPersonalThreadContext {
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
}

export interface ZaloPersonalThreadProfile {
  displayName: string | null;
  avatarUrl: string | null;
}

export interface ZaloPersonalConversationProfile {
  threadType: ZaloThreadKind;
  userId: string | null;
  displayName: string | null;
  zaloName: string | null;
  alias: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  backgroundAvatarUrl: string | null;
  gender: number | null;
  dateOfBirth: number | null;
  dateOfBirthText: string | null;
  phoneNumber: string | null;
  status: string | null;
  globalId: string | null;
  isFriend: boolean | null;
  isBlocked: boolean | null;
  friendRequest: {
    incoming: boolean;
    outgoing: boolean;
    seen: boolean;
    addFriendPrivacy: number;
  } | null;
  group: {
    groupId: string;
    name: string | null;
    description: string | null;
    avatarUrl: string | null;
    creatorId: string | null;
    adminIds: string[];
    members: Array<{
      userId: string;
      displayName: string | null;
      zaloName: string | null;
      avatarUrl: string | null;
      isAdmin: boolean;
    }>;
    totalMembers: number;
    maxMembers: number | null;
    createdAt: number | null;
    settings: Record<string, boolean | number>;
  } | null;
}

export interface ZaloPersonalConversationSettings {
  pinned: boolean;
  muted: boolean;
  mute: {
    duration: number;
    startTime: number;
    muteMode: number;
  } | null;
  markedUnread: boolean;
  alias: string | null;
}

/** One @mention inside an outgoing/incoming message's text — matches zca-js's own `Mention` shape. */
export interface ZaloPersonalMention {
  pos: number;
  uid: string;
  len: number;
}

export interface ZaloPersonalSticker {
  id: number;
  cateId: number;
  type: number;
  text: string | null;
  previewUrl: string | null;
  staticUrl: string | null;
  webpUrl: string | null;
  spriteUrl: string | null;
  totalFrames: number | null;
  duration: number | null;
  animated: boolean;
}

/** A file to send along with (or instead of) message text. */
export interface ZaloPersonalOutgoingAttachment {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

export interface ZaloPersonalGroupSummary {
  members?: NonNullable<ZaloPersonalConversationProfile['group']>['members'];
  threadId: string;
  displayName: string | null;
  avatarUrl: string | null;
  memberCount: number | null;
}

/** One member of a group, as reported by `getGroupInfo`'s `currentMems`. */
export interface ZaloPersonalGroupMember {
  id: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface ZaloPersonalAlias {
  threadId: string;
  alias: string;
}

export interface ZaloPersonalReceivedFriendRequest {
  userId: string;
  displayName: string;
  zaloName: string | null;
  avatarUrl: string | null;
  phoneNumber: string | null;
  message: string | null;
  sentAt: string | null;
  seen: boolean;
}

export interface ZaloPersonalDeleteChatLastMessage {
  ownerId: string;
  cliMsgId: string;
  globalMsgId: string;
}

export interface ZaloPersonalHistoryPage {
  messages: ZaloPersonalIncomingMessage[];
  /** Cursor Zalo returned for the next, older page. */
  nextCursor: string | null;
  /** Only true when Zalo explicitly says another page exists. */
  hasMore: boolean;
}

/**
 * One thread advertised by Zalo's current-inbox preload response.
 *
 * `lastMessageId` is deliberately kept as an opaque cursor. Zalo message ids
 * are ordered, but they are not timestamps and must not be written into
 * `lastMessageAt`.
 */
export interface ZaloPersonalRecentThread {
  threadId: string;
  threadType: ZaloThreadKind;
  lastMessageId: string | null;
}

/** Current chat registry plus the latest message payloads Zalo returned. */
export interface ZaloPersonalRecentInbox {
  threads: ZaloPersonalRecentThread[];
  messages: ZaloPersonalIncomingMessage[];
}

/**
 * A reaction ("cảm xúc") on a message — a like, heart, laugh, etc. Zalo
 * allows exactly one per person per message; `icon` empty string means the
 * reaction was removed.
 */
export interface ZaloPersonalReactionEvent {
  userId: string;
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
  /** The id of the message being reacted to (not the reaction's own id). */
  messageId: string;
  senderId: string;
  senderName: string | null;
  isSelf: boolean;
  icon: string;
  reactedAt: Date;
}

/**
 * The peer has now seen one of our own messages — fired as Zalo's own
 * "đã xem" receipt, never for a message the peer sent (zca-js only reports
 * this for the account's own outgoing side; a 1-1 event is always the other
 * person, and a group event has already been filtered down to other
 * members by the connector layer below).
 */
export interface ZaloPersonalSeenEvent {
  userId: string;
  connectionId: string;
  threadId: string;
  threadType: ZaloThreadKind;
  /** The newest message id the peer has seen up through. */
  messageId: string;
  /** Group chats only: who has seen `messageId` so far. */
  seenUids: string[] | null;
  seenAt: Date;
}

export interface ZaloPersonalContact {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  friendshipStatus:
    'FRIEND' | 'INCOMING_REQUEST' | 'OUTGOING_REQUEST' | 'NONE' | 'UNKNOWN';
}

/** This nick's current relationship with a looked-up user. */
export interface ZaloPersonalFriendRequestStatus {
  isFriend: boolean;
  /** This nick has already sent them a request, still pending. */
  isRequested: boolean;
  /** They have already sent this nick a request, still pending. */
  isRequesting: boolean;
}

/**
 * How `sendFriendRequest` actually landed. Zalo folds a few existing-
 * relationship cases into specific error codes instead of letting the
 * request through (see the connection manager), so a caller gets one of
 * these back rather than always "sent" — none of the non-`sent` cases are
 * failures worth retrying.
 */
export type ZaloPersonalFriendRequestOutcome =
  | 'sent'
  /** Already friends — nothing to send. */
  | 'already_friends'
  /** Zalo refused, most likely because they have blocked this nick. */
  | 'blocked'
  /** They had already sent a request first; Zalo treated this as accepting it. */
  | 'accepted_their_request';

export interface ZaloPersonalAddMemberResult {
  added: string[];
  failed: string[];
}

export interface ZaloPersonalConnectedSession {
  connectionId: string;
  externalUserId: string;
  displayName: string;
  avatarUrl: string | null;
  connectionMethod: 'zca-js-qr';
  /** Versioned JSON envelope. It is encrypted by the service before storage. */
  credential: string;
  connectedAt: Date;
  lastSeenAt: Date;
}

export interface ZaloPersonalStateChange {
  connectionId: string;
  state: ZaloPersonalConnectionState;
  challengeExpiresAt?: Date | null;
}

export interface ZaloPersonalLifecycleHandlers {
  onStateChange(change: ZaloPersonalStateChange): Promise<void>;
  onConnected(session: ZaloPersonalConnectedSession): Promise<void>;
  onConnectionClosed?(connectionId: string): Promise<void>;
  onError?(connectionId: string): Promise<void>;
}

export interface ZaloPersonalConnectorContext {
  userId: string;
  connectionId?: string | null;
  credential?: string;
  lifecycle?: ZaloPersonalLifecycleHandlers;
}

export interface ZaloPersonalConnectorStatus {
  connected: boolean;
  state: ZaloPersonalConnectionState;
  externalUserId?: string;
  displayName?: string;
  avatarUrl?: string | null;
}

export interface ZaloPersonalConnector {
  onConnectionState?(
    listener: (event: {
      userId: string;
      connectionId: string;
      state: ZaloPersonalConnectionState;
    }) => void,
  ): () => void;
  collaborationApi?(
    connectionId: string,
  ): import('./zalo-collaboration-api').ZaloCollaborationApi;
  onReceipt?(listener: (event: ZaloPersonalReceiptEvent) => void): () => void;
  mutateGroup?(
    connectionId: string,
    mutation: ZaloGroupMutation,
  ): Promise<ZaloGroupMutationResult>;
  listFriends(
    connectionId: string,
    count: number,
    page: number,
  ): Promise<GetAllFriendsResponse>;
  startConnection(
    context: ZaloPersonalConnectorContext,
  ): Promise<ZaloPersonalConnectionChallenge>;
  getConnectionStatus(
    context: ZaloPersonalConnectorContext,
  ): Promise<ZaloPersonalConnectorStatus | null>;
  disconnect(context: ZaloPersonalConnectorContext): Promise<void>;
  /** Subscribes to every live session's incoming messages; returns an unsubscribe. */
  onMessage(
    listener: (message: ZaloPersonalIncomingMessage) => void,
  ): () => void;
  /** Subscribes to messages being recalled; returns an unsubscribe. */
  onUndo(listener: (event: ZaloPersonalUndoEvent) => void): () => void;
  /** Subscribes to reactions being added or removed; returns an unsubscribe. */
  onReaction(listener: (event: ZaloPersonalReactionEvent) => void): () => void;
  /** Subscribes to the peer having seen one of our messages; returns an unsubscribe. */
  onSeen(listener: (event: ZaloPersonalSeenEvent) => void): () => void;
  /** Reacts to (or, with `Reactions.NONE`, un-reacts to) a message we hold. */
  addReaction(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
      icon: string;
    },
  ): Promise<void>;
  /** Recalls a message we sent. Zalo needs both of its ids. */
  undoMessage(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
    },
  ): Promise<void>;
  /** Zalo deleteMessage(..., true): hide only for this account, not recall. */
  deleteMessageForMe(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
      senderId: string;
    },
  ): Promise<void>;
  /** Text-only native forward; returns a provider-confirmed id. */
  forwardText(
    context: ZaloPersonalThreadContext & { text: string },
  ): Promise<{ messageId: string }>;
  /**
   * Uploads the audio to the thread, then sends it as a voice note. zca-js
   * `sendVoice` only accepts a URL, so the upload supplies Zalo's own.
   */
  sendVoice(
    context: ZaloPersonalThreadContext & {
      attachment: ZaloPersonalOutgoingAttachment;
    },
  ): Promise<{ messageId: string; voiceUrl: string }>;
  sendMessage(
    context: ZaloPersonalThreadContext & {
      text: string;
      quote?: import('zca-js').SendMessageQuote;
      attachment?: ZaloPersonalOutgoingAttachment;
      mentions?: ZaloPersonalMention[];
      styles?: import('zca-js').Style[];
    },
  ): Promise<{ messageId: string | null }>;
  sendContactCard?(
    context: ZaloPersonalThreadContext & {
      contactUserId: string;
      phoneNumber?: string;
    },
  ): Promise<{ messageId: string | null }>;
  sendSticker(
    context: ZaloPersonalThreadContext & {
      sticker: Pick<ZaloPersonalSticker, 'id' | 'cateId' | 'type'>;
    },
  ): Promise<{ messageId: string | null }>;
  /** Name/avatar for a thread, or null when the lookup fails — never throws. */
  fetchThreadProfile(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalThreadProfile | null>;
  /**
   * This nick's own current name/avatar, straight from Zalo — for "Tải lại"
   * on an already-connected nick whose profile changed since it last logged
   * in. Null when the session isn't live or the lookup fails — never throws.
   */
  fetchOwnProfile(
    connectionId: string,
  ): Promise<ZaloPersonalThreadProfile | null>;
  /** Full profile/group metadata that Zalo actually returns for this thread. */
  fetchConversationProfile(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalConversationProfile | null>;
  fetchConversationSettings(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalConversationSettings>;
  setPinnedConversation(
    context: ZaloPersonalThreadContext,
    pinned: boolean,
  ): Promise<void>;
  setMutedConversation(
    context: ZaloPersonalThreadContext,
    muted: boolean,
    durationSeconds?: number,
  ): Promise<void>;
  setUnreadConversation(
    context: ZaloPersonalThreadContext,
    unread: boolean,
  ): Promise<void>;
  setFriendAlias(
    context: ZaloPersonalThreadContext,
    alias: string | null,
  ): Promise<void>;
  leaveGroup(context: ZaloPersonalThreadContext): Promise<void>;
  searchStickers(
    connectionId: string,
    query: string,
    limit: number,
  ): Promise<ZaloPersonalSticker[]>;
  getStickerCategory(
    connectionId: string,
    cateId: number,
  ): Promise<ZaloPersonalSticker[]>;
  /** Every group this nick belongs to, with its name and avatar. */
  listGroups(
    connectionId: string,
    groupIds?: string[],
  ): Promise<ZaloPersonalGroupSummary[]>;
  /** User aliases ("biệt danh") configured by the connected Zalo account. */
  listAliases(connectionId: string): Promise<ZaloPersonalAlias[]>;
  /**
   * The current inbox from `preloadconvers/get-last-msgs`.
   *
   * Unlike `listGroups`, this is a conversation source: it contains both
   * USER and GROUP threads and the latest message payloads Zalo still has in
   * its preload window.
   */
  fetchRecentInbox(connectionId: string): Promise<ZaloPersonalRecentInbox>;
  /**
   * Current members of a group, for labelling "đã xem" receipts (which only
   * carry uids). Returns null on any failure — this only decorates a seen
   * receipt, and losing the labels must never cost us the receipt itself.
   */
  fetchGroupMembers(
    connectionId: string,
    groupId: string,
  ): Promise<ZaloPersonalGroupMember[] | null>;
  /**
   * One page of old messages for a thread kind, newest page first.
   *
   * This is the websocket sync channel the Zalo client itself uses, and the
   * only route to history for either thread kind — Zalo has retired the REST
   * `api/group/history` endpoint this used to pair with for groups. Pass the
   * oldest message id from a page back as `lastMessageId` to reach further
   * back. Resolves empty when there is nothing more.
   */
  fetchOldMessages(
    connectionId: string,
    threadType: ZaloThreadKind,
    lastMessageId?: string | null,
  ): Promise<ZaloPersonalIncomingMessage[]>;
  /** One cursor-paged history page for a concrete conversation. */
  fetchConversationHistory(
    context: ZaloPersonalThreadContext & {
      beforeMessageId?: string | null;
      limit?: number;
    },
  ): Promise<ZaloPersonalHistoryPage>;
  /** Looks up a Zalo user by phone number, for adding them to a group. */
  findContactByPhone(
    connectionId: string,
    phoneNumber: string,
    options?: { rawErrors?: boolean; includeFriendship?: boolean },
  ): Promise<ZaloPersonalContact | null>;
  /**
   * This nick's current relationship with a user — friends already, a
   * pending request either way, or neither. Returns null on any failure:
   * this only decorates the "kết bạn" button, and losing the label must
   * never block the lookup that found the user in the first place.
   */
  getFriendRequestStatus(
    connectionId: string,
    userId: string,
  ): Promise<ZaloPersonalFriendRequestStatus | null>;
  /** Sends a friend request ("kết bạn") to a user. */
  sendFriendRequest(
    connectionId: string,
    userId: string,
    message: string,
  ): Promise<ZaloPersonalFriendRequestOutcome>;
  /** Lists incoming friend requests waiting to be accepted or rejected. */
  listReceivedFriendRequests?(
    connectionId: string,
  ): Promise<ZaloPersonalReceivedFriendRequest[]>;
  /** Accepts an incoming friend request from `userId`. */
  acceptFriendRequest?(connectionId: string, userId: string): Promise<void>;
  /** Rejects an incoming friend request from `userId`. */
  rejectFriendRequest?(connectionId: string, userId: string): Promise<void>;
  /** Removes (unfriends) an existing Zalo friend. */
  removeFriend?(connectionId: string, userId: string): Promise<void>;
  /** Deletes a chat thread on Zalo up to `lastMessage`. */
  deleteChat?(
    context: ZaloPersonalThreadContext,
    lastMessage: ZaloPersonalDeleteChatLastMessage,
  ): Promise<void>;
  /** Adds one or more members (by Zalo user id) to a group we belong to. */
  addGroupMembers(
    connectionId: string,
    groupId: string,
    memberIds: string[],
  ): Promise<ZaloPersonalAddMemberResult>;
}

/** Safe default: no QR, no authorization URL, and no Zalo network calls. */
export class UnconfiguredZaloPersonalConnector implements ZaloPersonalConnector {
  listFriends(): Promise<GetAllFriendsResponse> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }
  startConnection(
    _context: ZaloPersonalConnectorContext,
  ): Promise<ZaloPersonalConnectionChallenge> {
    void _context;
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  getConnectionStatus(): Promise<null> {
    return Promise.resolve(null);
  }

  disconnect(): Promise<void> {
    return Promise.resolve();
  }

  onMessage(): () => void {
    return () => undefined;
  }

  onUndo(): () => void {
    return () => undefined;
  }

  onReaction(): () => void {
    return () => undefined;
  }

  onSeen(): () => void {
    return () => undefined;
  }

  undoMessage(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  deleteMessageForMe(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  forwardText(): Promise<{ messageId: string }> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  sendVoice(): Promise<{ messageId: string; voiceUrl: string }> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  addReaction(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  sendMessage(): Promise<{ messageId: string | null }> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  sendSticker(): Promise<{ messageId: string | null }> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  fetchThreadProfile(): Promise<null> {
    return Promise.resolve(null);
  }

  fetchOwnProfile(): Promise<null> {
    return Promise.resolve(null);
  }

  fetchConversationProfile(): Promise<null> {
    return Promise.resolve(null);
  }

  fetchConversationSettings(): Promise<ZaloPersonalConversationSettings> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  setPinnedConversation(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  setMutedConversation(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  setUnreadConversation(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  setFriendAlias(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  leaveGroup(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  searchStickers(): Promise<ZaloPersonalSticker[]> {
    return Promise.resolve([]);
  }

  getStickerCategory(): Promise<ZaloPersonalSticker[]> {
    return Promise.resolve([]);
  }

  listGroups(): Promise<ZaloPersonalGroupSummary[]> {
    return Promise.resolve([]);
  }

  listAliases(): Promise<ZaloPersonalAlias[]> {
    return Promise.resolve([]);
  }

  fetchRecentInbox(): Promise<ZaloPersonalRecentInbox> {
    return Promise.resolve({ threads: [], messages: [] });
  }

  fetchGroupMembers(): Promise<null> {
    return Promise.resolve(null);
  }

  fetchOldMessages(): Promise<ZaloPersonalIncomingMessage[]> {
    return Promise.resolve([]);
  }

  fetchConversationHistory(): Promise<ZaloPersonalHistoryPage> {
    return Promise.resolve({ messages: [], nextCursor: null, hasMore: false });
  }

  findContactByPhone(): Promise<null> {
    return Promise.resolve(null);
  }

  getFriendRequestStatus(): Promise<null> {
    return Promise.resolve(null);
  }

  sendFriendRequest(): Promise<ZaloPersonalFriendRequestOutcome> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  listReceivedFriendRequests(): Promise<ZaloPersonalReceivedFriendRequest[]> {
    return Promise.resolve([]);
  }

  acceptFriendRequest(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  rejectFriendRequest(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  removeFriend(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  deleteChat(): Promise<void> {
    throw new NotImplementedException(
      'Zalo Personal connector is not configured',
    );
  }

  addGroupMembers(): Promise<ZaloPersonalAddMemberResult> {
    return Promise.resolve({ added: [], failed: [] });
  }
}
