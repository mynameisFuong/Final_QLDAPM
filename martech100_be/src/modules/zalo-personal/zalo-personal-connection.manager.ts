import { normalizeZaloReceipt } from './zalo-receipt';
import { zaloImageDimensions } from './zalo-image-metadata';
import { requiresZaloAuthentication } from './zalo-recovery-policy';
import { confirmedZaloMessageId } from './zalo-send-confirmation';
import { collaborationApi } from './zalo-collaboration-api';
import {
  ZALO_RECONNECT_GRACE_MS,
  isZaloStatusReconnecting,
  zaloReconnectDelay,
} from './zalo-connection-status';
import type { ZaloPersonalReceiptEvent } from './zalo-personal.connector';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'crypto';
import {
  API,
  CloseReason,
  Credentials,
  GroupMessage,
  LoginQRCallbackEvent,
  LoginQRCallbackEventType,
  Message,
  MuteAction,
  MuteDuration,
  Reaction,
  SeenMessage,
  StickerDetail,
  ThreadType,
  Undo,
  UserMessage,
  ZaloApiError,
} from 'zca-js';
import {
  ZaloPersonalAddMemberResult,
  ZaloGroupMutation,
  ZaloGroupMutationResult,
  ZaloPersonalAlias,
  ZaloPersonalConnectionChallenge,
  ZaloPersonalConnectionState,
  ZaloPersonalConversationProfile,
  ZaloPersonalConversationSettings,
  ZaloPersonalContact,
  ZaloPersonalDeleteChatLastMessage,
  ZaloPersonalFriendRequestOutcome,
  ZaloPersonalFriendRequestStatus,
  ZaloPersonalReceivedFriendRequest,
  ZaloPersonalGroupMember,
  ZaloPersonalGroupSummary,
  ZaloPersonalHistoryPage,
  ZaloPersonalIncomingMessage,
  ZaloPersonalLifecycleHandlers,
  ZaloPersonalMention,
  ZaloPersonalOutgoingAttachment,
  ZaloPersonalRecentInbox,
  ZaloPersonalReactionEvent,
  ZaloPersonalSeenEvent,
  ZaloPersonalSticker,
  ZaloPersonalThreadProfile,
  ZaloPersonalUndoEvent,
  ZaloThreadKind,
} from './zalo-personal.connector';
import { DefaultZcaJsClientFactory } from './zca-js-client.factory';
import { I18nContext } from 'nestjs-i18n';

const QR_TTL_MS = 100_000;
const MAX_QR_BASE64_LENGTH = 2_000_000;

/**
 * How many group ids to resolve per `getGroupInfo` call. The endpoint takes a
 * list, so batching keeps a nick with dozens of groups to a handful of
 * requests instead of one per group.
 */
const GROUP_INFO_BATCH_SIZE = 50;

/**
 * How long to wait for an `old_messages` page. Zalo answers in well under a
 * second when it has anything; silence means there is nothing older.
 */
const OLD_MESSAGES_TIMEOUT_MS = 10_000;

const RECENT_INBOX_API_NAME = '__martechGetRecentInbox';
const GROUP_HISTORY_API_NAME = '__martechGetGroupHistory';

interface RawRecentThread {
  idTo?: unknown;
  isGroup?: unknown;
  lastMsgId?: unknown;
}

interface RawRecentInbox {
  msgs?: unknown[];
  groupMsgs?: unknown[];
  clearUnreads?: RawRecentThread[];
}

interface RawGroupHistory {
  groupMsgs?: unknown[];
  lastMsgId?: unknown;
  hasMore?: unknown;
}

interface GroupHistoryParams {
  groupId: string;
  cursor: string | null;
  limit: number;
}

type RecentInboxApi = API & {
  [RECENT_INBOX_API_NAME]?: () => Promise<RawRecentInbox>;
  [GROUP_HISTORY_API_NAME]?: (
    params: GroupHistoryParams,
  ) => Promise<RawGroupHistory>;
};

/** States a runtime can sit in while still occupying the user's single QR slot. */
const TERMINAL_STATES: ZaloPersonalConnectionState[] = [
  'EXPIRED',
  'ERROR',
  'DISCONNECTED',
];

interface RuntimeSession {
  userId: string;
  connectionId: string;
  state: ZaloPersonalConnectionState;
  lifecycle: ZaloPersonalLifecycleHandlers;
  api?: API;
  externalUserId?: string;
  qrCode?: string;
  expiresAt?: Date;
  abortQr?: () => unknown;
  expiryTimer?: NodeJS.Timeout;
  eventQueue: Promise<void>;
  resolveChallenge: (challenge: ZaloPersonalConnectionChallenge) => void;
  rejectChallenge: (error: Error) => void;
  challengeSettled: boolean;
  credentials?: Credentials;
}

export interface ZaloPersonalClosedEvent {
  userId: string;
  connectionId: string;
}

export interface ZaloPersonalErrorEvent {
  userId: string;
  connectionId: string;
  error: unknown;
}

/**
 * Owns every live zca-js session in this process.
 *
 * Runtimes are keyed by `connectionId` (one per QR attempt or reconnect), not
 * by platform user, so a single user can drive several Zalo nicks at once.
 * What stays one-per-user is the *pending* QR challenge: scanning two codes
 * concurrently is confusing and Zalo rate-limits it anyway.
 */
@Injectable()
export class ZaloPersonalConnectionManager {
  private readonly runtimes = new Map<string, RuntimeSession>();
  private readonly historyRequests = new Map<string, Promise<unknown>>();
  private readonly sendWindows = new Map<string, number[]>();
  private readonly lookupWindows = new Map<string, number[]>();
  private loginPending = false;
  private readonly receiptSubscribers = new Set<
    (event: ZaloPersonalReceiptEvent) => void
  >();
  onReceipt(listener: (event: ZaloPersonalReceiptEvent) => void) {
    this.receiptSubscribers.add(listener);
    return () => this.receiptSubscribers.delete(listener);
  }
  private readonly messageSubscribers = new Set<
    (event: ZaloPersonalIncomingMessage) => void
  >();
  private readonly undoSubscribers = new Set<
    (event: ZaloPersonalUndoEvent) => void
  >();
  private readonly reactionSubscribers = new Set<
    (event: ZaloPersonalReactionEvent) => void
  >();
  private readonly seenSubscribers = new Set<
    (event: ZaloPersonalSeenEvent) => void
  >();
  private readonly closedSubscribers = new Set<
    (event: ZaloPersonalClosedEvent) => void
  >();
  private readonly errorSubscribers = new Set<
    (event: ZaloPersonalErrorEvent) => void
  >();

  constructor(private readonly clientFactory: DefaultZcaJsClientFactory) {}
  onModuleDestroy(): void {
    for (const runtime of [...this.runtimes.values()])
      this.destroyRuntime(runtime);
  }

  async start(
    userId: string,
    lifecycle: ZaloPersonalLifecycleHandlers,
  ): Promise<ZaloPersonalConnectionChallenge> {
    const pending = this.findPendingRuntime(userId);
    if (pending) {
      throw new ConflictException(
        I18nContext.current()!.t('zalo.connectionAlreadyInProgress'),
      );
    }

    const connectionId = randomUUID();
    let resolveChallenge!: (challenge: ZaloPersonalConnectionChallenge) => void;
    let rejectChallenge!: (error: Error) => void;
    const challengePromise = new Promise<ZaloPersonalConnectionChallenge>(
      (resolve, reject) => {
        resolveChallenge = resolve;
        rejectChallenge = reject;
      },
    );
    const runtime: RuntimeSession = {
      userId,
      connectionId,
      state: 'CONNECTING',
      lifecycle,
      eventQueue: Promise.resolve(),
      resolveChallenge,
      rejectChallenge,
      challengeSettled: false,
      expiresAt: new Date(Date.now() + QR_TTL_MS),
    };
    this.runtimes.set(connectionId, runtime);
    this.scheduleExpiry(runtime);
    try {
      await lifecycle.onStateChange({
        connectionId,
        state: 'CONNECTING',
        challengeExpiresAt: runtime.expiresAt,
      });
    } catch (error) {
      this.runtimes.delete(connectionId);
      this.clearExpiryTimer(runtime);
      throw error;
    }
    void this.runQrLogin(runtime);
    return challengePromise;
  }

  async restore(
    userId: string,
    connectionId: string,
    credentials: Credentials,
    lifecycle: ZaloPersonalLifecycleHandlers,
  ): Promise<ZaloPersonalConnectionState> {
    this.assertConnectionId(connectionId);
    if (this.runtimes.has(connectionId))
      return this.runtimes.get(connectionId)!.state;

    const runtime = this.createRestoredRuntime(userId, connectionId, lifecycle);
    this.runtimes.set(connectionId, runtime);
    await lifecycle.onStateChange({ connectionId, state: 'RECONNECTING' });
    try {
      if (this.loginPending) throw new Error('LOGIN_BUSY');
      this.loginPending = true;
      const login = Promise.resolve()
        .then(() => this.clientFactory.create().login(credentials))
        .finally(() => {
          this.loginPending = false;
        });
      // SDK cannot cancel login: dispose any result arriving after timeout.
      void login.then(
        (api) => {
          if (!this.isCurrent(runtime)) api.listener.stop();
        },
        () => undefined,
      );
      let timer: NodeJS.Timeout | undefined;
      const api = await Promise.race([
        login,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('LOGIN_TIMEOUT')), 20_000);
          timer.unref();
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
      if (!this.isCurrent(runtime)) {
        api.listener.stop();
        return 'DISCONNECTED';
      }
      let profileTimer: NodeJS.Timeout | undefined;
      const profile = (
        await Promise.race([
          api.fetchAccountInfo(),
          new Promise<never>((_, reject) => {
            profileTimer = setTimeout(
              () => reject(new Error('PROFILE_TIMEOUT')),
              20_000,
            );
            profileTimer.unref();
          }),
        ]).finally(() => {
          if (profileTimer) clearTimeout(profileTimer);
        })
      ).profile;
      if (!this.isCurrent(runtime)) {
        api.listener.stop();
        return 'DISCONNECTED';
      }
      const externalUserId = api.getOwnId() || profile.userId;
      this.assertExternalAccountAvailable(connectionId, externalUserId);
      runtime.api = api;
      runtime.externalUserId = externalUserId;
      runtime.state = 'CONNECTED';
      await lifecycle.onStateChange({ connectionId, state: 'CONNECTED' });
      this.attachListener(runtime);
      return 'CONNECTED';
    } catch (error) {
      const state = requiresZaloAuthentication(error)
        ? 'AUTH_REQUIRED'
        : 'ERROR';
      runtime.state = state;
      if (!this.isCurrent(runtime)) return 'DISCONNECTED';
      await lifecycle.onStateChange({ connectionId, state });
      this.destroyRuntime(runtime);
      return state;
    }
  }

  getStatus(connectionId: string): {
    state: ZaloPersonalConnectionState;
    externalUserId?: string;
  } | null {
    const runtime = this.runtimes.get(connectionId);
    if (!runtime) return null;
    return {
      state: runtime.state,
      externalUserId: runtime.externalUserId,
    };
  }

  disconnect(connectionId?: string | null): void {
    if (!connectionId) return;
    this.assertConnectionId(connectionId);
    const runtime = this.runtimes.get(connectionId);
    if (!runtime) return;
    this.destroyRuntime(runtime);
  }

  async sendMessage(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    text: string,
    attachment?: ZaloPersonalOutgoingAttachment,
    quote?: import('zca-js').SendMessageQuote,
    mentions?: ZaloPersonalMention[],
    styles?: import('zca-js').Style[],
  ): Promise<{ messageId: string | null }> {
    const api = await this.connectedApi(connectionId);
    const now = Date.now();
    const sends = (this.sendWindows.get(connectionId) ?? []).filter(
      (time) => now - time < 60_000,
    );
    if (sends.length >= 10)
      throw new HttpException(
        {
          message:
            I18nContext.current()?.t('zalo.sendRateLimit') ??
            'Local Zalo send rate limit reached',
          error: 'ZALO_LOCAL_SEND_RATE_LIMIT',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    sends.push(now);
    this.sendWindows.set(connectionId, sends);
    const result = await api.sendMessage(
      {
        msg: text,
        ...(quote ? { quote } : {}),
        ...(mentions?.length ? { mentions } : {}),
        ...(styles?.length ? { styles } : {}),
        ...(attachment
          ? {
              attachments: [
                {
                  data: attachment.buffer,
                  filename: withExtension(
                    attachment.filename,
                    attachment.contentType,
                  ),
                  metadata: {
                    totalSize: attachment.buffer.byteLength,
                    ...zaloImageDimensions(
                      attachment.buffer,
                      attachment.contentType,
                    ),
                  },
                },
              ],
            }
          : {}),
      },
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    // An attachment-only send returns its id under `attachment`, leaving
    // `message` null — take whichever one Zalo filled in.
    // A caption can be accepted while the attachment fails; require its own id.
    const sent = attachment ? result.attachment?.[0] : result.message;
    return { messageId: confirmedZaloMessageId(sent?.msgId) };
  }

  /**
   * zca-js `sendVoice` takes a URL only. The audio is first uploaded to the
   * same thread as a plain file (the upload itself posts nothing), and the
   * CDN url Zalo returns is what the voice message points at.
   */
  async sendVoice(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    attachment: ZaloPersonalOutgoingAttachment,
  ): Promise<{ messageId: string; voiceUrl: string }> {
    const api = await this.connectedApi(connectionId);
    const type = threadType === 'GROUP' ? ThreadType.Group : ThreadType.User;
    const [uploaded] = await api.uploadAttachment(
      {
        data: attachment.buffer,
        filename: withExtension(attachment.filename, attachment.contentType),
        metadata: { totalSize: attachment.buffer.byteLength },
      },
      threadId,
      type,
    );
    const voiceUrl =
      uploaded && 'fileUrl' in uploaded ? uploaded.fileUrl : null;
    if (!voiceUrl || !voiceUrl.toLowerCase().startsWith('https://'))
      throw new BadGatewayException('Zalo chưa xác nhận tệp ghi âm.');
    const result = await api.sendVoice({ voiceUrl }, threadId, type);
    const messageId = confirmedZaloMessageId(result?.msgId);
    if (!messageId)
      throw new BadGatewayException('Zalo chưa xác nhận tin nhắn thoại.');
    return { messageId, voiceUrl };
  }

  async sendSticker(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    sticker: Pick<ZaloPersonalSticker, 'id' | 'cateId' | 'type'>,
  ): Promise<{ messageId: string | null }> {
    const result = await (
      await this.connectedApi(connectionId)
    ).sendSticker(
      sticker,
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    return { messageId: confirmedZaloMessageId(result.msgId) };
  }

  async sendContactCard(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    userId: string,
    phoneNumber?: string,
  ) {
    const result = await (
      await this.connectedApi(connectionId)
    ).sendCard(
      { userId, ...(phoneNumber ? { phoneNumber } : {}) },
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    return { messageId: confirmedZaloMessageId(result?.msgId) };
  }

  async undoMessage(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    messageId: string,
    clientMessageId: string,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.undo(
      { msgId: messageId, cliMsgId: clientMessageId },
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
  }

  async deleteMessageForMe(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    messageId: string,
    clientMessageId: string,
    senderId: string,
  ): Promise<void> {
    await (
      await this.connectedApi(connectionId)
    ).deleteMessage(
      {
        data: {
          msgId: messageId,
          cliMsgId: clientMessageId,
          uidFrom: senderId,
        },
        threadId,
        type: threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
      },
      true,
    );
  }

  async forwardText(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    text: string,
  ): Promise<{ messageId: string }> {
    const result = await (
      await this.connectedApi(connectionId)
    ).forwardMessage(
      { message: text },
      [threadId],
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    const accepted = result.success?.[0];
    const messageId = confirmedZaloMessageId(accepted?.msgId);
    if (result.fail?.length || !messageId)
      throw new BadGatewayException('Zalo chưa xác nhận chuyển tiếp tin nhắn.');
    return { messageId };
  }

  onUndo(listener: (event: ZaloPersonalUndoEvent) => void): () => void {
    this.undoSubscribers.add(listener);
    return () => this.undoSubscribers.delete(listener);
  }

  onReaction(listener: (event: ZaloPersonalReactionEvent) => void): () => void {
    this.reactionSubscribers.add(listener);
    return () => this.reactionSubscribers.delete(listener);
  }

  onSeen(listener: (event: ZaloPersonalSeenEvent) => void): () => void {
    this.seenSubscribers.add(listener);
    return () => this.seenSubscribers.delete(listener);
  }

  async addReaction(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    messageId: string,
    clientMessageId: string,
    icon: string,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.addReaction(icon as Parameters<API['addReaction']>[0], {
      data: { msgId: messageId, cliMsgId: clientMessageId },
      threadId,
      type: threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    });
  }

  /** Resolves a Zalo user from a phone number, for adding them to a group. */
  async findContactByPhone(
    connectionId: string,
    phoneNumber: string,
    options?: { rawErrors?: boolean; includeFriendship?: boolean },
  ): Promise<ZaloPersonalContact | null> {
    const api = await this.connectedApi(connectionId);
    // Shared application budget for interactive and bulk lookups. This is
    // deliberately not presented as Zalo's undocumented provider quota.
    const now = Date.now();
    const lookups = (this.lookupWindows.get(connectionId) ?? []).filter(
      (at) => now - at < 60_000,
    );
    if (lookups.length >= 10)
      throw new HttpException(
        {
          message: 'Local Zalo lookup rate limit reached',
          error: 'ZALO_LOCAL_LOOKUP_RATE_LIMIT',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    lookups.push(now);
    this.lookupWindows.set(connectionId, lookups);
    let user: Awaited<ReturnType<API['findUser']>> | undefined;
    try {
      // zca-js 2.2.0 treats upstream code 216 as a successful response with
      // no data. That is the library's explicit "not found" contract.
      user = await api.findUser(phoneNumber);
    } catch (error) {
      // Bulk processing must distinguish provider safeguards from a genuine
      // not-found result; interactive callers keep their existing response.
      if (options?.rawErrors) throw error;
      throw new BadGatewayException({
        message: 'Zalo không thể xử lý yêu cầu tìm kiếm lúc này.',
        error: 'ZALO_PERSONAL_LOOKUP_FAILED',
      });
    }
    if (!user?.uid) return null;

    if (options?.includeFriendship === false)
      return {
        userId: user.uid,
        displayName: user.display_name || user.zalo_name || null,
        avatarUrl: user.avatar || null,
        friendshipStatus: 'UNKNOWN',
      };

    const requestStatus = await api
      .getFriendRequestStatus(user.uid)
      .catch(() => null);
    const friendshipStatus: ZaloPersonalContact['friendshipStatus'] =
      requestStatus === null
        ? 'UNKNOWN'
        : requestStatus.is_friend === 1
          ? 'FRIEND'
          : requestStatus.is_requested === 1
            ? 'INCOMING_REQUEST'
            : requestStatus.is_requesting === 1
              ? 'OUTGOING_REQUEST'
              : 'NONE';

    return {
      userId: user.uid,
      displayName: user.display_name || user.zalo_name || null,
      avatarUrl: user.avatar || null,
      friendshipStatus,
    };
  }

  /** This nick's current relationship with a user — see the type's own doc. */
  async getFriendRequestStatus(
    connectionId: string,
    userId: string,
  ): Promise<ZaloPersonalFriendRequestStatus | null> {
    const api = await this.connectedApi(connectionId);
    try {
      const status = await api.getFriendRequestStatus(userId);
      return {
        isFriend: status.is_friend === 1,
        isRequested: status.is_requested === 1,
        isRequesting: status.is_requesting === 1,
      };
    } catch {
      return null;
    }
  }

  /**
   * Sends a friend request ("kết bạn"). Zalo rejects three existing-
   * relationship cases with specific error codes instead of letting the
   * request through — see `sendFriendRequestFactory`'s own doc comment in
   * zca-js — so those are mapped to an outcome instead of propagating as a
   * generic failure; any other error still throws.
   */
  async sendFriendRequest(
    connectionId: string,
    userId: string,
    message: string,
  ): Promise<ZaloPersonalFriendRequestOutcome> {
    const api = await this.connectedApi(connectionId);
    try {
      await api.sendFriendRequest(message, userId);
      return 'sent';
    } catch (error) {
      if (error instanceof ZaloApiError) {
        if (error.code === 225) return 'already_friends';
        if (error.code === 215) return 'blocked';
        if (error.code === 222) return 'accepted_their_request';
      }
      throw error;
    }
  }

  /**
   * Lists pending incoming friend requests via Zalo's `getFriendRecommendations`
   * endpoint (`recommType === 2` corresponds to `ReceivedFriendRequest`).
   */
  async listReceivedFriendRequests(
    connectionId: string,
  ): Promise<ZaloPersonalReceivedFriendRequest[]> {
    const api = await this.connectedApi(connectionId);
    const response = await api.getFriendRecommendations();
    const items = Array.isArray(response?.recommItems)
      ? response.recommItems
      : [];

    const requests: Array<
      ZaloPersonalReceivedFriendRequest & { sortTime: number }
    > = [];

    for (const item of items) {
      const info = item?.dataInfo;
      if (!info || info.recommType !== 2 || !info.userId) continue;
      const rawTime = Number(info.recommTime);
      const timeMs =
        Number.isFinite(rawTime) && rawTime > 0
          ? rawTime > 1e12
            ? rawTime
            : rawTime * 1000
          : 0;
      const messageText =
        info.recommInfo?.message?.trim() ||
        info.recommInfo?.customText?.trim() ||
        null;

      requests.push({
        userId: String(info.userId),
        displayName:
          info.displayName?.trim() ||
          info.zaloName?.trim() ||
          String(info.userId),
        zaloName: info.zaloName?.trim() || null,
        avatarUrl: info.avatar?.trim() || null,
        phoneNumber: info.phoneNumber?.trim() || null,
        message: messageText,
        sentAt: timeMs > 0 ? new Date(timeMs).toISOString() : null,
        seen: Boolean(info.isSeenFriendReq),
        sortTime: timeMs,
      });
    }

    requests.sort((a, b) => b.sortTime - a.sortTime);
    return requests.map(({ sortTime: _sortTime, ...rest }) => rest);
  }

  async acceptFriendRequest(
    connectionId: string,
    userId: string,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.acceptFriendRequest(userId);
  }

  async rejectFriendRequest(
    connectionId: string,
    userId: string,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.rejectFriendRequest(userId);
  }

  async removeFriend(connectionId: string, userId: string): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.removeFriend(userId);
  }

  async deleteChat(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    lastMessage: ZaloPersonalDeleteChatLastMessage,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    await api.deleteChat(
      lastMessage,
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
  }

  async addGroupMembers(
    connectionId: string,
    groupId: string,
    memberIds: string[],
  ): Promise<ZaloPersonalAddMemberResult> {
    const api = await this.connectedApi(connectionId);
    const result = await api.addUserToGroup(memberIds, groupId);
    const failed = result.errorMembers ?? [];
    const added = memberIds.filter((id) => !failed.includes(id));
    return { added, failed };
  }

  collaborationApi(connectionId: string) {
    // Lazy on purpose: resolving the api per call lets a nick that is
    // reconnecting when the caller grabs the handle still be waited out.
    return collaborationApi(() => this.connectedApi(connectionId));
  }

  async mutateGroup(
    connectionId: string,
    input: ZaloGroupMutation,
  ): Promise<ZaloGroupMutationResult> {
    const api = await this.connectedApi(connectionId);
    try {
      if (input.action === 'CREATE') {
        const result = await api.createGroup({
          name: input.name,
          members: input.memberIds,
        });
        if (
          typeof result?.groupId !== 'string' ||
          !/^[1-9]\d{0,31}$/.test(result.groupId)
        )
          throw new BadGatewayException('Zalo chưa xác nhận tạo nhóm.');
        // A valid group receipt must survive missing/partial member metadata.
        // Conflicting or unreported members remain unknown, never assumed sent.
        const memberIds = (value: unknown): string[] =>
          Array.isArray(value)
            ? [
                ...new Set(
                  value.filter(
                    (id): id is string =>
                      typeof id === 'string' && input.memberIds.includes(id),
                  ),
                ),
              ]
            : [];
        const succeeded = memberIds(result.sucessMembers);
        const failed = memberIds(result.errorMembers);
        return {
          groupId: result.groupId,
          succeededMemberIds: succeeded.filter((id) => !failed.includes(id)),
          failedMemberIds: failed.filter((id) => !succeeded.includes(id)),
        };
      }
      if (input.action === 'ADD' || input.action === 'REMOVE') {
        const result =
          input.action === 'ADD'
            ? await api.addUserToGroup(input.memberIds, input.groupId)
            : await api.removeUserFromGroup(input.memberIds, input.groupId);
        if (!Array.isArray(result?.errorMembers))
          throw new BadGatewayException(
            'Zalo chưa xác nhận danh sách thành viên.',
          );
        return {
          groupId: input.groupId,
          succeededMemberIds: input.memberIds.filter(
            (id) => !result.errorMembers.includes(id),
          ),
          failedMemberIds: result.errorMembers,
        };
      }
      if (input.action === 'GRANT_ADMIN' || input.action === 'REVOKE_ADMIN') {
        const result =
          input.action === 'GRANT_ADMIN'
            ? await api.addGroupDeputy(input.memberIds, input.groupId)
            : await api.removeGroupDeputy(input.memberIds, input.groupId);
        if (result !== '')
          throw new BadGatewayException(
            'Zalo chưa xác nhận quyền quản trị nhóm.',
          );
        return {
          groupId: input.groupId,
          succeededMemberIds: input.memberIds,
          failedMemberIds: [],
        };
      }
      if (input.action === 'RENAME') {
        const result = await api.changeGroupName(input.name, input.groupId);
        if (!result || typeof result.status !== 'number')
          throw new BadGatewayException('Zalo chưa xác nhận đổi tên nhóm.');
      } else if (input.action === 'AVATAR') {
        const result = await api.changeGroupAvatar(
          {
            data: input.image,
            filename: 'avatar.jpg',
            metadata: {
              width: input.width,
              height: input.height,
              totalSize: input.image.length,
            },
          },
          input.groupId,
        );
        if (result !== '')
          throw new BadGatewayException('Zalo chưa xác nhận đổi ảnh nhóm.');
      }
      return {
        groupId: input.groupId,
        succeededMemberIds: [],
        failedMemberIds: [],
      };
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      if (
        input.action === 'CREATE' &&
        error instanceof ZaloApiError &&
        Number.isFinite(error.code) &&
        error.code !== 0
      )
        throw new BadGatewayException({
          code: 'GROUP_PROVIDER_REJECTED',
          providerRejected: true,
          providerCode: error.code,
          message: `Zalo từ chối tạo nhóm (mã ${error.code}). Kiểm tra quyền thêm thành viên và giới hạn tài khoản.`,
        });
      if (error instanceof ZaloApiError && error.code === 166)
        throw new ForbiddenException({
          code: 'ZALO_GROUP_PERMISSION_DENIED',
          message: I18nContext.current()!.t('zalo.groupPermissionDeniedManage'),
        });
      throw new BadGatewayException({
        code: 'ZALO_GROUP_ACTION_FAILED',
        message:
          'Zalo không xác nhận thao tác nhóm; kiểm tra trạng thái trước khi thử lại.',
      });
    }
  }

  /**
   * Best-effort name/avatar for a thread. Returns null on any failure: this
   * only decorates the inbox list, and losing a label must never cost us the
   * message that triggered the lookup.
   *
   * Deliberately does *not* wait out a `RECONNECTING` nick: this runs per
   * incoming message, so blocking would stall ingestion. Skipping a label is
   * not an error either way — nothing is failed, the next sync relabels.
   */
  async fetchThreadProfile(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
  ): Promise<ZaloPersonalThreadProfile | null> {
    const runtime = this.runtimes.get(connectionId);
    if (!runtime?.api || runtime.state !== 'CONNECTED') return null;
    try {
      if (threadType === 'GROUP') {
        const group = (await runtime.api.getGroupInfo(threadId)).gridInfoMap?.[
          threadId
        ];
        if (!group) return null;
        return {
          displayName: group.name || null,
          avatarUrl: group.fullAvt || group.avt || null,
        };
      }
      const info = await runtime.api.getUserInfo(threadId);
      const profile = this.pickProfileEntry(info?.changed_profiles, threadId);
      let avatarUrl = profile?.avatar || null;
      if (!avatarUrl && typeof runtime.api.getFullAvatar === 'function') {
        const full = await runtime.api.getFullAvatar(threadId).catch(() => null);
        avatarUrl = full?.full_avatar || null;
      }
      const displayName = profile?.displayName || profile?.zaloName || null;
      if (!displayName && !avatarUrl) return null;
      return {
        displayName,
        avatarUrl,
      };
    } catch {
      return null;
    }
  }

  private pickProfileEntry<T>(
    map: Record<string, T> | undefined,
    threadId: string,
  ): T | undefined {
    if (!map) return undefined;
    const direct = map[threadId] ?? map[`${threadId}_0`];
    if (direct) return direct;
    const prefix = `${threadId}_`;
    const matchedKey = Object.keys(map).find((key) => key.startsWith(prefix));
    return matchedKey ? map[matchedKey] : undefined;
  }

  async fetchConversationProfile(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
  ): Promise<ZaloPersonalConversationProfile | null> {
    const api = await this.connectedApi(connectionId);
    if (threadType === 'GROUP') {
      const group = (await api.getGroupInfo(threadId)).gridInfoMap?.[threadId];
      if (!group) return null;
      const adminIds = group.adminIds ?? [];
      const members = (group.currentMems ?? []).map((member) => ({
        userId: member.id,
        displayName: member.dName || member.zaloName || null,
        zaloName: member.zaloName || null,
        avatarUrl: member.avatar || member.avatar_25 || null,
        isAdmin: adminIds.includes(member.id),
      }));
      // Some accounts/groups get `getGroupInfo` responses with `memberIds`
      // and `currentMems` both empty — the roster only shows up in
      // `memVerList`, each entry shaped "<userId>_<version>". Fall back to
      // that so the member list (and thus @mention) still resolves.
      const memberIds = group.memberIds?.length
        ? group.memberIds
        : ((group as unknown as { memVerList?: string[] }).memVerList ?? [])
            .map((entry) => entry.split('_')[0])
            .filter((id): id is string => Boolean(id));
      // One bounded batch for this authorized group, never one call/message.
      const missing = memberIds
        .filter((id) => !members.some((m) => m.userId === id && m.avatarUrl))
        .slice(0, 20);
      if (missing.length && typeof api.getGroupMembersInfo === 'function') {
        const info = await api.getGroupMembersInfo(missing).catch(() => null);
        for (const id of missing) {
          const profile = info?.profiles?.[id];
          if (!profile || profile.id !== id) continue;
          const member = {
            userId: id,
            displayName: profile.displayName || profile.zaloName || null,
            zaloName: profile.zaloName || null,
            avatarUrl: profile.avatar || null,
            isAdmin: adminIds.includes(id),
          };
          const index = members.findIndex((m) => m.userId === id);
          if (index < 0) members.push(member);
          else members[index] = member;
        }
      }
      return {
        threadType,
        userId: null,
        displayName: group.name || null,
        zaloName: null,
        alias: null,
        avatarUrl: group.fullAvt || group.avt || null,
        coverUrl: null,
        backgroundAvatarUrl: null,
        gender: null,
        dateOfBirth: null,
        dateOfBirthText: null,
        phoneNumber: null,
        status: null,
        globalId: group.globalId || null,
        isFriend: null,
        isBlocked: null,
        friendRequest: null,
        group: {
          groupId: threadId,
          name: group.name || null,
          description: group.desc || null,
          avatarUrl: group.fullAvt || group.avt || null,
          creatorId: group.creatorId || null,
          adminIds,
          members,
          totalMembers: group.totalMember ?? group.memberIds?.length ?? 0,
          maxMembers: group.maxMember ?? null,
          createdAt: group.createdTime ?? null,
          settings: Object.fromEntries(
            Object.entries(group.setting ?? {}).map(([key, value]) => [
              key,
              typeof value === 'number' ? value : Boolean(value),
            ]),
          ),
        },
      };
    }

    const [info, aliasRows, friendRequest, fullAvatar] = await Promise.all([
      api.getUserInfo(threadId),
      this.listAliases(connectionId).catch(() => [] as ZaloPersonalAlias[]),
      api.getFriendRequestStatus(threadId).catch(() => null),
      api.getFullAvatar(threadId).catch(() => null),
    ]);
    const profile = this.pickProfileEntry(info?.changed_profiles, threadId);
    const unchanged = this.pickProfileEntry(info?.unchanged_profiles, threadId);
    if (!profile && !unchanged && !fullAvatar?.full_avatar) return null;
    const alias = aliasRows.find((item) => item.threadId === threadId)?.alias;
    return {
      threadType,
      userId: profile?.userId || threadId,
      displayName: profile?.displayName || profile?.zaloName || null,
      zaloName: profile?.zaloName || null,
      alias: alias || null,
      avatarUrl: fullAvatar?.full_avatar || profile?.avatar || null,
      coverUrl: profile?.cover || null,
      backgroundAvatarUrl:
        fullAvatar?.bk_full_avatar || profile?.bgavatar || null,
      gender: profile?.gender ?? null,
      dateOfBirth: profile?.dob ?? null,
      dateOfBirthText: profile?.sdob || null,
      phoneNumber: profile?.phoneNumber || null,
      status: profile?.status || null,
      globalId: profile?.globalId || null,
      isFriend:
        friendRequest !== null
          ? friendRequest.is_friend === 1
          : profile?.isFr !== undefined
            ? profile.isFr === 1
            : unchanged?.isFr !== undefined
              ? unchanged.isFr === 1
              : null,
      isBlocked:
        profile?.isBlocked !== undefined
          ? profile.isBlocked === 1
          : (unchanged?.isBlocked ?? null),
      friendRequest:
        friendRequest === null
          ? null
          : {
              incoming: friendRequest.is_requested === 1,
              outgoing: friendRequest.is_requesting === 1,
              seen: friendRequest.isSeenFriendReq,
              addFriendPrivacy: friendRequest.addFriendPrivacy,
            },
      group: null,
    };
  }

  async fetchConversationSettings(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
  ): Promise<ZaloPersonalConversationSettings> {
    const api = await this.connectedApi(connectionId);
    const [pins, mute, unread, aliases] = await Promise.all([
      api.getPinConversations(),
      api.getMute(),
      api.getUnreadMark(),
      threadType === 'USER'
        ? this.listAliases(connectionId)
        : Promise.resolve([]),
    ]);
    const muteEntries =
      threadType === 'GROUP' ? mute.groupChatEntries : mute.chatEntries;
    const muteEntry = muteEntries.find(
      (entry) => String(entry.id) === threadId,
    );
    const unreadEntries =
      threadType === 'GROUP' ? unread.data.convsGroup : unread.data.convsUser;
    return {
      pinned: pins.conversations.map(String).includes(threadId),
      muted: Boolean(muteEntry),
      mute: muteEntry
        ? {
            duration: muteEntry.duration,
            startTime: muteEntry.startTime,
            muteMode: muteEntry.muteMode,
          }
        : null,
      markedUnread: unreadEntries.some(
        (entry) => String(entry.id) === threadId,
      ),
      alias:
        aliases.find((entry) => entry.threadId === threadId)?.alias ?? null,
    };
  }

  async setPinnedConversation(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    pinned: boolean,
  ): Promise<void> {
    const result = await (
      await this.connectedApi(connectionId)
    ).setPinnedConversations(
      pinned,
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    if (result !== '')
      throw new BadGatewayException('Zalo chưa xác nhận ghim hội thoại.');
  }

  async setMutedConversation(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    muted: boolean,
    durationSeconds?: number,
  ): Promise<void> {
    const result = await (
      await this.connectedApi(connectionId)
    ).setMute(
      {
        action: muted ? MuteAction.MUTE : MuteAction.UNMUTE,
        duration: muted
          ? (durationSeconds ?? MuteDuration.FOREVER)
          : MuteDuration.FOREVER,
      },
      threadId,
      threadType === 'GROUP' ? ThreadType.Group : ThreadType.User,
    );
    if (result !== '')
      throw new BadGatewayException('Zalo chưa xác nhận tắt tiếng hội thoại.');
  }

  async setUnreadConversation(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    unread: boolean,
  ): Promise<void> {
    const api = await this.connectedApi(connectionId);
    const type = threadType === 'GROUP' ? ThreadType.Group : ThreadType.User;
    if (unread) await api.addUnreadMark(threadId, type);
    else await api.removeUnreadMark(threadId, type);
  }

  async setFriendAlias(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    alias: string | null,
  ): Promise<void> {
    if (threadType !== 'USER') {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.nicknameUserOnly'),
      );
    }
    const api = await this.connectedApi(connectionId);
    if (alias) await api.changeFriendAlias(alias, threadId);
    else await api.removeFriendAlias(threadId);
  }

  async leaveGroup(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
  ): Promise<void> {
    if (threadType !== 'GROUP') {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.canOnlyLeaveGroup'),
      );
    }
    try {
      await (await this.connectedApi(connectionId)).leaveGroup(threadId);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof ZaloApiError && error.code === 166) return;
      if (error instanceof ZaloApiError) {
        throw new BadGatewayException({
          code: 'ZALO_LEAVE_GROUP_FAILED',
          providerCode: error.code,
          message:
            error.message ||
            'Không thể rời nhóm trên Zalo. Nếu bạn là trưởng nhóm, hãy chuyển quyền trưởng nhóm trước khi rời.',
        });
      }
      throw new BadGatewayException({
        code: 'ZALO_LEAVE_GROUP_FAILED',
        message: 'Không thể rời nhóm trên Zalo. Vui lòng thử lại.',
      });
    }
  }

  async searchStickers(
    connectionId: string,
    query: string,
    limit: number,
  ): Promise<ZaloPersonalSticker[]> {
    const api = await this.connectedApi(connectionId);
    const [searched, suggestedIds] = await Promise.all([
      api.searchSticker(query, limit),
      api.getStickers(query).catch(() => []),
    ]);
    const ids = [
      ...new Set([...searched.map((item) => item.sticker_id), ...suggestedIds]),
    ].slice(0, limit);
    if (ids.length === 0) return [];
    return (await api.getStickersDetail(ids)).map(mapSticker);
  }

  async getStickerCategory(
    connectionId: string,
    cateId: number,
  ): Promise<ZaloPersonalSticker[]> {
    return (
      await (
        await this.connectedApi(connectionId)
      ).getStickerCategoryDetail(cateId)
    ).map(mapSticker);
  }

  /**
   * This nick's own current name/avatar, straight from Zalo — for refreshing
   * a nick's card after it logged in with a stale cached profile. Null when
   * the session isn't live or the lookup fails — never throws.
   *
   * This one waits a reconnect out (unlike the best-effort lookups above):
   * the caller is a user-triggered refresh that turns a null into a 503, so
   * returning early for a `RECONNECTING` nick would surface the relogin as
   * an error. See `zalo-connection-status.ts`.
   */
  async fetchOwnProfile(
    connectionId: string,
  ): Promise<ZaloPersonalThreadProfile | null> {
    const runtime = await this.awaitConnectedRuntime(connectionId).catch(
      () => null,
    );
    if (!runtime?.api || runtime.state !== 'CONNECTED') return null;
    try {
      const profile = (await runtime.api.fetchAccountInfo()).profile;
      return {
        displayName: profile.displayName || profile.zaloName || null,
        avatarUrl: profile.avatar || null,
      };
    } catch {
      return null;
    }
  }

  /**
   * Every group the nick belongs to. `getAllGroups` only yields ids, so the
   * names and avatars come from a second, batched `getGroupInfo` pass.
   */
  async listGroups(
    connectionId: string,
    requestedIds?: string[],
  ): Promise<ZaloPersonalGroupSummary[]> {
    const api = await this.connectedApi(connectionId);
    const groupIds = requestedIds
      ? [...new Set(requestedIds)]
      : Object.keys((await api.getAllGroups()).gridVerMap ?? {});
    const groups: ZaloPersonalGroupSummary[] = [];

    for (
      let index = 0;
      index < groupIds.length;
      index += GROUP_INFO_BATCH_SIZE
    ) {
      const batch = groupIds.slice(index, index + GROUP_INFO_BATCH_SIZE);
      const infoMap = (await api.getGroupInfo(batch)).gridInfoMap ?? {};
      for (const threadId of batch) {
        const info = infoMap[threadId];
        // removed/unchanged groups may be absent from gridInfoMap. Do not
        // replace good cached metadata with an unresolved empty response.
        if (!info) continue;
        groups.push({
          threadId,
          displayName: info.name || null,
          avatarUrl: info.fullAvt || info.avt || null,
          members: (info.currentMems ?? []).map((member) => ({
            userId: member.id,
            displayName: member.dName || member.zaloName || null,
            zaloName: member.zaloName || null,
            avatarUrl: member.avatar || member.avatar_25 || null,
            isAdmin: (info.adminIds ?? []).includes(member.id),
          })),
          memberCount:
            Number.isInteger(info.totalMember) && info.totalMember >= 0
              ? info.totalMember
              : Array.isArray(info.memberIds)
                ? info.memberIds.length
                : null,
        });
      }
    }
    return groups;
  }

  async listAliases(connectionId: string): Promise<ZaloPersonalAlias[]> {
    const api = await this.connectedApi(connectionId);
    const aliases: ZaloPersonalAlias[] = [];
    const pageSize = 100;

    // The alias API is page based. Stop on a short page; the hard cap avoids
    // an accidental endless loop if Zalo repeats a page.
    for (let page = 1; page <= 20; page += 1) {
      const response = await api.getAliasList(pageSize, page);
      const items = response.items ?? [];
      for (const item of items) {
        const threadId = scalarString(item.userId);
        const alias = typeof item.alias === 'string' ? item.alias.trim() : '';
        if (threadId && alias) aliases.push({ threadId, alias });
      }
      if (items.length < pageSize) break;
    }
    return aliases;
  }

  /**
   * Loads Zalo Web's current conversation registry.
   *
   * zca-js 2.2 does not expose this endpoint, but its supported `custom()`
   * hook gives us the authenticated context and encryption helpers. The
   * response is the source Zalo Web uses to preload the inbox: `clearUnreads`
   * describes both USER and GROUP threads, while `msgs`/`groupMsgs` contain
   * the latest payloads still available in the preload window.
   */
  async fetchRecentInbox(
    connectionId: string,
  ): Promise<ZaloPersonalRecentInbox> {
    const runtime = await this.awaitConnectedRuntime(connectionId);
    const api = runtime.api as RecentInboxApi;

    if (!api[RECENT_INBOX_API_NAME]) {
      api.custom<RawRecentInbox, undefined>(
        RECENT_INBOX_API_NAME,
        async ({ ctx, utils }) => {
          const encryptedParams = utils.encodeAES(
            JSON.stringify({
              threadIdLocalMsgId: JSON.stringify({}),
              imei: ctx.imei,
            }),
          );
          if (!encryptedParams) {
            throw new Error('Failed to encrypt recent inbox request');
          }
          const serviceUrl = utils.makeURL(
            `${api.zpwServiceMap.conversation[0]}/api/preloadconvers/get-last-msgs`,
            { params: encryptedParams },
          );
          const response = await utils.request(serviceUrl, { method: 'GET' });
          return utils.resolve(response, (result) => {
            const data = result.data as RawRecentInbox | string;
            return typeof data === 'string'
              ? (JSON.parse(data) as RawRecentInbox)
              : data;
          });
        },
      );
    }

    const load = api[RECENT_INBOX_API_NAME];
    if (!load) throw new Error('Recent inbox API was not registered');
    const raw = await load();

    const threadMap = new Map<
      string,
      ZaloPersonalRecentInbox['threads'][number]
    >();
    for (const item of raw.clearUnreads ?? []) {
      const threadId = scalarString(item.idTo);
      if (!threadId) continue;
      const candidate = {
        threadId,
        threadType:
          Number(item.isGroup) === 1 ? ('GROUP' as const) : ('USER' as const),
        lastMessageId: scalarString(item.lastMsgId),
      };
      const existing = threadMap.get(threadId);
      if (
        !existing ||
        compareOpaqueMessageIds(
          candidate.lastMessageId,
          existing.lastMessageId,
        ) > 0
      ) {
        threadMap.set(threadId, candidate);
      }
    }

    const messages: ZaloPersonalIncomingMessage[] = [];
    for (const item of raw.msgs ?? []) {
      const normalized = this.normalizeMessage(
        runtime,
        new UserMessage(runtime.externalUserId ?? '', item as never),
      );
      if (normalized)
        messages.push(await this.enrichSticker(runtime, normalized));
    }
    for (const item of raw.groupMsgs ?? []) {
      const normalized = this.normalizeMessage(
        runtime,
        new GroupMessage(runtime.externalUserId ?? '', item as never),
      );
      if (normalized)
        messages.push(await this.enrichSticker(runtime, normalized));
    }

    return { threads: [...threadMap.values()], messages };
  }

  /**
   * Cursor-paged history for one concrete thread.
   *
   * Zalo Web currently exposes this only for GROUP conversations. USER
   * history remains available solely through the account-wide 510 timeline,
   * so callers should keep that timeline as the USER fallback.
   */
  async fetchConversationHistory(
    connectionId: string,
    threadId: string,
    threadType: ZaloThreadKind,
    beforeMessageId: string | null = null,
    limit = 50,
  ): Promise<ZaloPersonalHistoryPage> {
    if (threadType === 'USER') {
      // Zalo exposes USER history only as an account-wide websocket page.
      // Advance its global cursor, then retain the concrete thread requested
      // by the caller. This is less efficient than GROUP REST history but
      // still gives the service cursor pagination without inventing an API.
      const page = await this.fetchOldMessages(
        connectionId,
        'USER',
        beforeMessageId,
      );
      const oldest = page.reduce<string | null>(
        (candidate, message) =>
          !candidate ||
          compareOpaqueMessageIds(message.messageId, candidate) < 0
            ? message.messageId
            : candidate,
        null,
      );
      return {
        messages: page.filter((message) => message.threadId === threadId),
        nextCursor: oldest,
        hasMore: page.length > 0,
      };
    }

    const runtime = await this.awaitConnectedRuntime(connectionId);
    const api = runtime.api as RecentInboxApi;
    if (!api[GROUP_HISTORY_API_NAME]) {
      api.custom<RawGroupHistory, GroupHistoryParams>(
        GROUP_HISTORY_API_NAME,
        async ({ ctx, utils, props }) => {
          const groupId = props.groupId.startsWith('g')
            ? props.groupId.slice(1)
            : props.groupId;
          const encryptedParams = utils.encodeAES(
            JSON.stringify({
              groupId,
              globalMsgId: props.cursor ?? 0,
              count: Math.min(Math.max(props.limit, 1), 50),
              msgIds: [],
              imei: ctx.imei,
              src: 3,
            }),
          );
          if (!encryptedParams) {
            throw new Error('Failed to encrypt group history request');
          }
          const serviceUrl = utils.makeURL(
            `${api.zpwServiceMap.group_cloud_message[0]}/api/cm/getrecentv2`,
            { params: encryptedParams, nretry: 0 },
          );
          const response = await utils.request(serviceUrl, { method: 'GET' });
          return utils.resolve(response, (result) => {
            const data = result.data as RawGroupHistory | string;
            return typeof data === 'string'
              ? (JSON.parse(data) as RawGroupHistory)
              : data;
          });
        },
      );
    }

    const load = api[GROUP_HISTORY_API_NAME];
    if (!load) throw new Error('Group history API was not registered');
    const raw = await load({
      groupId: threadId,
      cursor: beforeMessageId,
      limit,
    });
    const messages: ZaloPersonalIncomingMessage[] = [];
    for (const item of raw.groupMsgs ?? []) {
      const normalized = this.normalizeMessage(
        runtime,
        new GroupMessage(runtime.externalUserId ?? '', item as never),
      );
      if (normalized)
        messages.push(await this.enrichSticker(runtime, normalized));
    }
    return {
      messages,
      nextCursor: scalarString(raw.lastMsgId),
      hasMore: raw.hasMore === true || Number(raw.hasMore) === 1,
    };
  }

  /**
   * Current members of a group, for labelling "đã xem" receipts — `getGroupInfo`
   * is the same call `fetchThreadProfile` already makes for a group's own
   * name/avatar, just reading `currentMems` off the same response instead.
   *
   * Best effort for the same reason as `fetchThreadProfile`: a reconnecting
   * nick yields an unlabelled receipt, never a failed request.
   */
  async fetchGroupMembers(
    connectionId: string,
    groupId: string,
  ): Promise<ZaloPersonalGroupMember[] | null> {
    const runtime = this.runtimes.get(connectionId);
    if (!runtime?.api || runtime.state !== 'CONNECTED') return null;
    try {
      const group = (await runtime.api.getGroupInfo(groupId)).gridInfoMap?.[
        groupId
      ];
      if (!group) return null;
      return group.currentMems.map((member) => ({
        id: member.id,
        name: member.dName || member.zaloName || null,
        avatarUrl: member.avatar || null,
      }));
    } catch {
      return null;
    }
  }

  /**
   * One page of old messages over the websocket — the same sync channel the
   * Zalo client itself uses (`cmd` 510 for 1-1, 511 for groups).
   *
   * `requestOldMessages` is fire-and-forget and the data comes back as an
   * `old_messages` event, so this pairs the request with a one-shot listener.
   * Resolving empty on timeout rather than throwing: a nick with nothing older
   * to send simply never answers, which is a normal outcome and not a failure
   * worth aborting a sync over.
   */
  fetchOldMessages(
    connectionId: string,
    threadType: ZaloThreadKind,
    lastMessageId?: string | null,
  ): Promise<ZaloPersonalIncomingMessage[]> {
    const previous =
      this.historyRequests.get(connectionId) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(() =>
        this.loadOldMessages(connectionId, threadType, lastMessageId),
      );
    this.historyRequests.set(connectionId, task);
    void task
      .finally(() => {
        if (this.historyRequests.get(connectionId) === task)
          this.historyRequests.delete(connectionId);
      })
      .catch(() => undefined);
    return task;
  }

  private async loadOldMessages(
    connectionId: string,
    threadType: ZaloThreadKind,
    lastMessageId?: string | null,
  ): Promise<ZaloPersonalIncomingMessage[]> {
    const runtime = await this.awaitConnectedRuntime(connectionId);
    const listener = runtime.api.listener;
    const wanted = threadType === 'GROUP' ? ThreadType.Group : ThreadType.User;

    return new Promise((resolve) => {
      const handler = (messages: Message[], type: ThreadType) => {
        if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
        // The channel is account-wide and answers one thread kind at a time,
        // so ignore a page that belongs to the other request.
        if (type !== wanted) return;
        const normalized = messages
          .map((message) => this.normalizeMessage(runtime, message))
          .filter((message): message is ZaloPersonalIncomingMessage =>
            Boolean(message),
          );
        void Promise.all(
          normalized.map((message) => this.enrichSticker(runtime, message)),
        ).then(finish, () => finish(normalized));
      };
      const finish = (messages: ZaloPersonalIncomingMessage[]) => {
        clearTimeout(timer);
        listener.off('old_messages', handler);
        resolve(messages);
      };

      const timer = setTimeout(() => finish([]), OLD_MESSAGES_TIMEOUT_MS);
      timer.unref();
      listener.on('old_messages', handler);
      listener.requestOldMessages(wanted, lastMessageId ?? null);
    });
  }

  onMessage(
    listener: (event: ZaloPersonalIncomingMessage) => void,
  ): () => void {
    this.messageSubscribers.add(listener);
    return () => this.messageSubscribers.delete(listener);
  }

  onConnectionClosed(
    listener: (event: ZaloPersonalClosedEvent) => void,
  ): () => void {
    this.closedSubscribers.add(listener);
    return () => this.closedSubscribers.delete(listener);
  }

  onError(listener: (event: ZaloPersonalErrorEvent) => void): () => void {
    this.errorSubscribers.add(listener);
    return () => this.errorSubscribers.delete(listener);
  }

  private async runQrLogin(runtime: RuntimeSession): Promise<void> {
    let authenticatedApi: API | undefined;
    try {
      const api = await this.clientFactory
        .create()
        .loginQR({ language: 'vi' }, (event) =>
          this.enqueueQrEvent(runtime, event),
        );
      authenticatedApi = api;
      await runtime.eventQueue;
      if (
        !this.isCurrent(runtime) ||
        ['EXPIRED', 'ERROR', 'DISCONNECTED'].includes(runtime.state)
      ) {
        api.listener.stop();
        return;
      }
      if (!runtime.credentials) {
        throw new Error('Zalo Personal credentials were not returned');
      }
      let profileTimer: NodeJS.Timeout | undefined;
      const profile = (
        await Promise.race([
          api.fetchAccountInfo(),
          new Promise<never>((_, reject) => {
            profileTimer = setTimeout(
              () => reject(new Error('PROFILE_TIMEOUT')),
              20_000,
            );
            profileTimer.unref();
          }),
        ]).finally(() => {
          if (profileTimer) clearTimeout(profileTimer);
        })
      ).profile;
      if (
        !this.isCurrent(runtime) ||
        ['EXPIRED', 'ERROR', 'DISCONNECTED'].includes(runtime.state)
      ) {
        api.listener.stop();
        return;
      }
      const externalUserId = api.getOwnId() || profile.userId;
      this.assertExternalAccountAvailable(runtime.connectionId, externalUserId);
      const now = new Date();
      const credential = JSON.stringify({
        version: 1,
        provider: 'zca-js',
        data: runtime.credentials,
      });
      runtime.api = api;
      runtime.externalUserId = externalUserId;
      runtime.state = 'CONNECTED';
      runtime.qrCode = undefined;
      runtime.expiresAt = undefined;
      runtime.abortQr = undefined;
      this.clearExpiryTimer(runtime);
      await runtime.lifecycle.onConnected({
        connectionId: runtime.connectionId,
        externalUserId,
        displayName:
          profile.displayName || profile.zaloName || profile.username,
        avatarUrl: profile.avatar || null,
        connectionMethod: 'zca-js-qr',
        credential,
        connectedAt: now,
        lastSeenAt: now,
      });
      runtime.credentials = undefined;
      if (!this.isCurrent(runtime)) {
        api.listener.stop();
        return;
      }
      this.attachListener(runtime);
    } catch {
      try {
        authenticatedApi?.listener.stop();
      } catch {
        /* Already closed. */
      }
      if (
        !this.isCurrent(runtime) ||
        runtime.state === 'EXPIRED' ||
        runtime.state === 'DISCONNECTED'
      ) {
        return;
      }
      runtime.state = 'ERROR';
      runtime.qrCode = undefined;
      this.clearExpiryTimer(runtime);
      await runtime.lifecycle.onStateChange({
        connectionId: runtime.connectionId,
        state: 'ERROR',
      });
      await runtime.lifecycle.onError?.(runtime.connectionId);
      if (!runtime.challengeSettled) {
        runtime.challengeSettled = true;
        runtime.rejectChallenge(
          new ServiceUnavailableException(
            'Unable to start Zalo Personal QR login',
          ),
        );
      }
    }
  }

  private enqueueQrEvent(
    runtime: RuntimeSession,
    event: LoginQRCallbackEvent,
  ): void {
    runtime.eventQueue = runtime.eventQueue
      .then(() => this.handleQrEvent(runtime, event))
      .catch(() => this.failRuntime(runtime));
  }

  private async handleQrEvent(
    runtime: RuntimeSession,
    event: LoginQRCallbackEvent,
  ): Promise<void> {
    if (!this.isCurrent(runtime)) return;
    switch (event.type) {
      case LoginQRCallbackEventType.QRCodeGenerated: {
        const image = event.data.image.replace(/^data:image\/png;base64,/, '');
        if (
          image.length === 0 ||
          image.length > MAX_QR_BASE64_LENGTH ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(image)
        ) {
          event.actions.abort();
          throw new Error('Invalid QR image');
        }
        runtime.state = 'WAITING_FOR_QR_SCAN';
        runtime.qrCode = `data:image/png;base64,${image}`;
        runtime.expiresAt = new Date(Date.now() + QR_TTL_MS);
        runtime.abortQr = event.actions.abort;
        this.scheduleExpiry(runtime);
        await runtime.lifecycle.onStateChange({
          connectionId: runtime.connectionId,
          state: 'WAITING_FOR_QR_SCAN',
          challengeExpiresAt: runtime.expiresAt,
        });
        if (!runtime.challengeSettled) {
          runtime.challengeSettled = true;
          runtime.resolveChallenge({
            connectionId: runtime.connectionId,
            status: 'waiting_for_qr_scan',
            qrCode: runtime.qrCode,
            expiresAt: runtime.expiresAt.toISOString(),
          });
        }
        break;
      }
      case LoginQRCallbackEventType.QRCodeExpired:
        await this.expireRuntime(runtime, event.actions.abort);
        break;
      case LoginQRCallbackEventType.QRCodeScanned:
        runtime.state = 'CONNECTING';
        runtime.qrCode = undefined;
        await runtime.lifecycle.onStateChange({
          connectionId: runtime.connectionId,
          state: 'CONNECTING',
          challengeExpiresAt: runtime.expiresAt,
        });
        break;
      case LoginQRCallbackEventType.QRCodeDeclined:
        event.actions.abort();
        await this.failRuntime(runtime);
        break;
      case LoginQRCallbackEventType.GotLoginInfo:
        runtime.credentials = {
          cookie: event.data.cookie,
          imei: event.data.imei,
          userAgent: event.data.userAgent,
          language: 'vi',
        };
        break;
    }
  }

  private attachListener(runtime: RuntimeSession): void {
    const listener = runtime.api?.listener;
    if (!listener) return;
    for (const [name, kind] of [
      ['seen_messages', 'SEEN'],
      ['delivered_messages', 'DELIVERED'],
    ] as const) {
      listener.on(
        name,
        (
          receipts: (
            import('zca-js').DeliveredMessage | import('zca-js').SeenMessage
          )[],
        ) => {
          if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
          for (const receipt of receipts) {
            for (const event of normalizeZaloReceipt(
              receipt,
              runtime.api!.getOwnId(),
              runtime,
              kind,
            )) {
              for (const subscriber of this.receiptSubscribers)
                subscriber(event);
            }
          }
        },
      );
    }
    listener.on('message', (message) => {
      if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
      const event = this.normalizeMessage(runtime, message);
      if (!event) return;
      void this.enrichSticker(runtime, event).then((enriched) => {
        if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
        for (const subscriber of this.messageSubscribers) subscriber(enriched);
      });
    });
    listener.on('undo', (undo: Undo) => {
      if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
      const event = this.normalizeUndo(runtime, undo);
      if (!event) return;
      for (const subscriber of this.undoSubscribers) subscriber(event);
    });
    listener.on('reaction', (reaction: Reaction) => {
      if (!this.isCurrent(runtime) || runtime.state !== 'CONNECTED') return;
      const event = this.normalizeReaction(runtime, reaction);
      if (!event) return;
      for (const subscriber of this.reactionSubscribers) subscriber(event);
    });
    listener.on('seen_messages', (seenMessages: SeenMessage[]) => {
      for (const seen of seenMessages) {
        const event = this.normalizeSeen(runtime, seen);
        if (!event) continue;
        for (const subscriber of this.seenSubscribers) subscriber(event);
      }
    });
    listener.on('connected', () => {
      if (!this.isCurrent(runtime) || runtime.state === 'AUTH_REQUIRED') return;
      runtime.state = 'CONNECTED';
      void runtime.lifecycle
        .onStateChange({
          connectionId: runtime.connectionId,
          state: 'CONNECTED',
        })
        .catch(() => undefined);
    });
    listener.on('closed', (code?: number) => {
      if (!this.isCurrent(runtime) || runtime.state === 'AUTH_REQUIRED') return;
      // Connector owns the bounded reconnect loop.
      // zca-js explicitly uses 3000 when another web connection replaces us.
      // Do not fight that connection with an automatic login loop.
      runtime.state =
        code === CloseReason.DuplicateConnection ||
        code === CloseReason.KickConnection
          ? 'AUTH_REQUIRED'
          : 'ERROR';
      void runtime.lifecycle
        .onStateChange({
          connectionId: runtime.connectionId,
          state: runtime.state,
        })
        .catch(() => undefined);
      void runtime.lifecycle
        .onConnectionClosed?.(runtime.connectionId)
        .catch(() => undefined);
      const event = {
        userId: runtime.userId,
        connectionId: runtime.connectionId,
      };
      for (const subscriber of this.closedSubscribers) subscriber(event);
    });
    listener.on('error', (error) => {
      if (!this.isCurrent(runtime) || runtime.state === 'AUTH_REQUIRED') return;
      runtime.state = requiresZaloAuthentication(error)
        ? 'AUTH_REQUIRED'
        : 'ERROR';
      void runtime.lifecycle
        .onStateChange({
          connectionId: runtime.connectionId,
          state: runtime.state,
        })
        .catch(() => undefined);
      void runtime.lifecycle
        .onError?.(runtime.connectionId)
        .catch(() => undefined);
      const event = {
        userId: runtime.userId,
        connectionId: runtime.connectionId,
        error,
      };
      for (const subscriber of this.errorSubscribers) subscriber(event);
    });
    // Recovery is owned by the connector; do not stack SDK retry loops.
    listener.start({ retryOnClose: false });
  }

  private normalizeMessage(
    runtime: RuntimeSession,
    message: Message,
  ): ZaloPersonalIncomingMessage | null {
    const data = message.data;
    if (!data?.msgId || !message.threadId) return null;
    const content = data.content;
    const isText = typeof content === 'string';
    const timestamp = Number(data.ts);
    return {
      userId: runtime.userId,
      connectionId: runtime.connectionId,
      threadId: message.threadId,
      threadType: message.type === ThreadType.Group ? 'GROUP' : 'USER',
      messageId: String(data.msgId),
      clientMessageId:
        data.cliMsgId !== null &&
        data.cliMsgId !== undefined &&
        data.cliMsgId !== ''
          ? String(data.cliMsgId)
          : null,
      senderId: data.uidFrom || null,
      senderName: data.dName || null,
      quoteData: {
        content: data.content,
        msgType: data.msgType,
        propertyExt: data.propertyExt,
        uidFrom: data.uidFrom,
        msgId: data.msgId,
        cliMsgId: data.cliMsgId,
        ts: data.ts,
        ttl: data.ttl,
      },
      quotedMessage: data.quote ?? null,
      isSelf: message.isSelf,
      messageType: data.msgType || null,
      body: isText ? content : extractAttachmentTitle(content),
      attachment: isText ? null : content,
      sentAt:
        Number.isFinite(timestamp) && timestamp > 0
          ? new Date(timestamp)
          : new Date(),
      receivedAt: new Date(),
      // Only group messages carry mentions at all (zca-js: `TGroupMessage`).
      ...(message.type === ThreadType.Group && message.data.mentions?.length
        ? { mentions: message.data.mentions }
        : {}),
    };
  }

  /** Adds renderable CDN metadata while retaining the exact sticker payload. */
  private async enrichSticker(
    runtime: RuntimeSession,
    event: ZaloPersonalIncomingMessage,
  ): Promise<ZaloPersonalIncomingMessage> {
    if (event.messageType !== 'chat.sticker') return event;
    const raw =
      event.attachment && typeof event.attachment === 'object'
        ? (event.attachment as Record<string, unknown>)
        : { value: event.attachment };
    const stickerId = scalarString(raw.id ?? raw.stickerId);
    const base = {
      raw,
      stickerId,
      cateId: scalarString(raw.cateId ?? raw.catId),
      type: raw.type ?? null,
    };
    if (!stickerId || !/^\d+$/.test(stickerId) || !runtime.api) {
      return { ...event, attachment: base };
    }
    try {
      const details = await runtime.api.getStickersDetail(Number(stickerId));
      const detail = details[0];
      if (!detail) return { ...event, attachment: base };
      return {
        ...event,
        attachment: {
          ...base,
          cateId: String(detail.cateId),
          text: detail.text || null,
          stickerUrl: detail.stickerUrl || null,
          stickerWebpUrl: detail.stickerWebpUrl || null,
          stickerSpriteUrl: detail.stickerSpriteUrl || null,
          url: detail.stickerWebpUrl || detail.stickerUrl || null,
          totalFrames: detail.totalFrames,
          duration: detail.duration,
        },
      };
    } catch {
      return { ...event, attachment: base };
    }
  }

  /**
   * Flattens a recall notification.
   *
   * The id of the *recalled* message is `content.globalMsgId` — `data.msgId`
   * is the notification's own id, so matching on it would never find the
   * message the user actually unsent.
   */
  private normalizeUndo(
    runtime: RuntimeSession,
    undo: Undo,
  ): ZaloPersonalUndoEvent | null {
    const content = undo.data?.content;
    if (!content?.globalMsgId || !undo.threadId) return null;
    const timestamp = Number(undo.data.ts);
    return {
      userId: runtime.userId,
      connectionId: runtime.connectionId,
      threadId: undo.threadId,
      threadType: undo.isGroup ? 'GROUP' : 'USER',
      messageId: String(content.globalMsgId),
      clientMessageId: content.cliMsgId ? String(content.cliMsgId) : null,
      isSelf: undo.isSelf,
      undoneAt:
        Number.isFinite(timestamp) && timestamp > 0
          ? new Date(timestamp)
          : new Date(),
    };
  }

  /**
   * Flattens a reaction notification.
   *
   * The reacted-to message's id is `content.rMsg[0].gMsgID` — distinct from
   * any id on the reaction event itself, the same way an undo's target lives
   * in a nested field rather than the envelope's own id.
   */
  private normalizeReaction(
    runtime: RuntimeSession,
    reaction: Reaction,
  ): ZaloPersonalReactionEvent | null {
    const content = reaction.data?.content;
    const target = content?.rMsg?.[0]?.gMsgID;
    if (!target || !reaction.threadId || !reaction.data?.uidFrom) return null;
    const timestamp = Number(reaction.data.ts);
    return {
      userId: runtime.userId,
      connectionId: runtime.connectionId,
      threadId: reaction.threadId,
      threadType: reaction.isGroup ? 'GROUP' : 'USER',
      messageId: String(target),
      senderId: reaction.data.uidFrom,
      senderName: reaction.data.dName || null,
      isSelf: reaction.isSelf,
      icon: content.rIcon ?? '',
      reactedAt:
        Number.isFinite(timestamp) && timestamp > 0
          ? new Date(timestamp)
          : new Date(),
    };
  }

  /**
   * Flattens a "đã xem" receipt. zca-js carries no timestamp on either shape,
   * so `seenAt` is just when we received it — fine for a "seen" indicator,
   * which only needs to flip on, not record the exact instant.
   *
   * A 1-1 event's `isSelf` is always false by construction in zca-js (it only
   * ever reports the peer's receipt on our own socket), and a group event has
   * already been filtered down to other members before it reaches here — so
   * every event that arrives at this point is genuinely "someone else saw it".
   */
  private normalizeSeen(
    runtime: RuntimeSession,
    seen: SeenMessage,
  ): ZaloPersonalSeenEvent | null {
    if (!seen.threadId || !seen.data?.msgId) return null;
    return {
      userId: runtime.userId,
      connectionId: runtime.connectionId,
      threadId: seen.threadId,
      threadType: seen.type === ThreadType.Group ? 'GROUP' : 'USER',
      messageId: String(seen.data.msgId),
      seenUids:
        seen.type === ThreadType.Group ? (seen.data.seenUids ?? []) : null,
      seenAt: new Date(),
    };
  }

  /**
   * The one place a live `api` handle is handed out, and therefore the one
   * place that implements the "RECONNECTING is not an error" rule — see
   * `zalo-connection-status.ts`. A nick mid-relogin is waited out rather
   * than rejected, so every caller below inherits that behaviour for free.
   */
  private async connectedApi(connectionId: string): Promise<API> {
    return (await this.awaitConnectedRuntime(connectionId)).api;
  }

  /** Read only: never restores, reconnects, or replaces an existing runtime. */
  async listFriends(connectionId: string, count: number, page: number) {
    return (await this.connectedApi(connectionId)).getAllFriends(count, page);
  }

  /**
   * Resolves once the runtime is usable. While the state is `RECONNECTING`
   * the login is already in flight, so this polls until it settles instead
   * of failing the request; the throw at the end only ever reports a state
   * that is genuinely unusable (`ERROR`, `EXPIRED`, `AUTH_REQUIRED`, gone),
   * or a reconnect that outlived `ZALO_RECONNECT_GRACE_MS`.
   */
  async awaitConnectedRuntime(
    connectionId: string,
  ): Promise<RuntimeSession & { api: API }> {
    this.assertConnectionId(connectionId);
    const deadline = Date.now() + ZALO_RECONNECT_GRACE_MS;
    let runtime = this.runtimes.get(connectionId);
    while (
      runtime &&
      (!runtime.api || runtime.state !== 'CONNECTED') &&
      isZaloStatusReconnecting(runtime.state) &&
      Date.now() < deadline
    ) {
      await zaloReconnectDelay();
      runtime = this.runtimes.get(connectionId);
    }
    if (!runtime?.api || runtime.state !== 'CONNECTED') {
      throw new ServiceUnavailableException({
        message: 'Zalo Personal session is not connected',
        error: 'ZALO_SESSION_OFFLINE',
      });
    }
    return runtime as RuntimeSession & { api: API };
  }

  private scheduleExpiry(runtime: RuntimeSession): void {
    this.clearExpiryTimer(runtime);
    runtime.expiryTimer = setTimeout(() => {
      void this.expireRuntime(runtime, runtime.abortQr);
    }, QR_TTL_MS);
    runtime.expiryTimer.unref();
  }

  private async expireRuntime(
    runtime: RuntimeSession,
    abort?: () => unknown,
  ): Promise<void> {
    if (!this.isCurrent(runtime)) return;
    runtime.state = 'EXPIRED';
    runtime.qrCode = undefined;
    runtime.expiresAt = undefined;
    this.clearExpiryTimer(runtime);
    try {
      abort?.();
    } catch {
      // The library may synchronously signal its already-aborted login promise.
    }
    await runtime.lifecycle.onStateChange({
      connectionId: runtime.connectionId,
      state: 'EXPIRED',
      challengeExpiresAt: null,
    });
    if (!runtime.challengeSettled) {
      runtime.challengeSettled = true;
      runtime.rejectChallenge(
        new ServiceUnavailableException('Zalo Personal QR challenge expired'),
      );
    }
  }

  private async failRuntime(runtime: RuntimeSession): Promise<void> {
    if (!this.isCurrent(runtime)) return;
    runtime.state = 'ERROR';
    runtime.qrCode = undefined;
    this.clearExpiryTimer(runtime);
    await runtime.lifecycle.onStateChange({
      connectionId: runtime.connectionId,
      state: 'ERROR',
      challengeExpiresAt: null,
    });
    await runtime.lifecycle.onError?.(runtime.connectionId);
    if (!runtime.challengeSettled) {
      runtime.challengeSettled = true;
      runtime.rejectChallenge(
        new ServiceUnavailableException(
          'Unable to start Zalo Personal QR login',
        ),
      );
    }
  }

  private destroyRuntime(runtime: RuntimeSession): void {
    if (this.isCurrent(runtime)) {
      this.runtimes.delete(runtime.connectionId);
      this.lookupWindows.delete(runtime.connectionId);
      this.sendWindows.delete(runtime.connectionId);
    }
    this.clearExpiryTimer(runtime);
    try {
      runtime.abortQr?.();
    } catch {
      // Already settled.
    }
    try {
      runtime.api?.listener.stop();
    } catch {
      // Runtime secrets still need to be cleared if the listener is already down.
    }
    if (!runtime.challengeSettled) {
      runtime.challengeSettled = true;
      runtime.rejectChallenge(
        new ServiceUnavailableException(
          'Zalo Personal connection was cancelled',
        ),
      );
    }
    runtime.qrCode = undefined;
    runtime.credentials = undefined;
    runtime.state = 'DISCONNECTED';
  }

  private clearExpiryTimer(runtime: RuntimeSession): void {
    if (runtime.expiryTimer) clearTimeout(runtime.expiryTimer);
    runtime.expiryTimer = undefined;
  }

  private isCurrent(runtime: RuntimeSession): boolean {
    return this.runtimes.get(runtime.connectionId) === runtime;
  }

  private findPendingRuntime(userId: string): RuntimeSession | undefined {
    for (const runtime of this.runtimes.values()) {
      if (
        runtime.userId === userId &&
        !runtime.externalUserId &&
        !TERMINAL_STATES.includes(runtime.state)
      ) {
        return runtime;
      }
    }
    return undefined;
  }

  /**
   * Zalo gives a logged-in client a single device slot, so two sessions on
   * the same nick evict each other in a loop. Reject the second one, whoever
   * started it.
   */
  private assertExternalAccountAvailable(
    connectionId: string,
    externalUserId: string,
  ): void {
    for (const runtime of this.runtimes.values()) {
      if (
        runtime.connectionId !== connectionId &&
        runtime.externalUserId === externalUserId
      ) {
        throw new ConflictException(
          I18nContext.current()!.t('zalo.accountAlreadyHasActiveSession'),
        );
      }
    }
  }

  private assertConnectionId(connectionId: string): void {
    if (!isUUID(connectionId, '4')) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidConnectionId'),
      );
    }
  }

  private createRestoredRuntime(
    userId: string,
    connectionId: string,
    lifecycle: ZaloPersonalLifecycleHandlers,
  ): RuntimeSession {
    return {
      userId,
      connectionId,
      state: 'RECONNECTING',
      lifecycle,
      eventQueue: Promise.resolve(),
      resolveChallenge: () => undefined,
      rejectChallenge: () => undefined,
      challengeSettled: true,
    };
  }
}

/** Extension → what zca-js maps onto Zalo's photo/video/voice/file upload. */
const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'application/pdf': 'pdf',
};

/**
 * zca-js types a filename as `${string}.${string}` and picks the upload
 * endpoint from the extension, so a browser upload with no extension (or a
 * renamed one) has to get a plausible extension or Zalo rejects it.
 */
function withExtension(
  filename: string,
  contentType: string,
): `${string}.${string}` {
  const base = filename.replace(/[/\\]/g, '_') || 'file';
  if (/\.[A-Za-z0-9]{1,8}$/.test(base)) return base as `${string}.${string}`;
  const extension = CONTENT_TYPE_EXTENSIONS[contentType.toLowerCase()] ?? 'bin';
  return `${base}.${extension}`;
}

/**
 * Non-text messages carry an object whose `title` is what Zalo itself shows
 * in a chat list (a file name, a link title). Anything else has no sensible
 * text form and stays null, with the raw payload kept alongside.
 *
 * Exception: a `chat.recommended` call event (`action` containing "call",
 * e.g. `recommened.misscall`) always carries the same literal placeholder
 * title `"sendBubbleMessage"` — never a real label — so it is dropped here;
 * `callOf()` (zalo-inbox-query.service.ts) derives the actual call summary
 * from the same payload instead.
 */
function extractAttachmentTitle(content: unknown): string | null {
  if (content && typeof content === 'object' && 'title' in content) {
    const record = content as { title?: unknown; action?: unknown };
    if (typeof record.action === 'string' && /call/i.test(record.action)) {
      return null;
    }
    const title = record.title;
    if (typeof title === 'string' && title.length > 0) return title;
  }
  return null;
}

function scalarString(value: unknown): string | null {
  if (typeof value === 'string') return value.length > 0 ? value : null;
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  return null;
}

function mapSticker(sticker: StickerDetail): ZaloPersonalSticker {
  const totalFrames = Number.isFinite(sticker.totalFrames)
    ? sticker.totalFrames
    : null;
  const duration = Number.isFinite(sticker.duration) ? sticker.duration : null;
  return {
    id: sticker.id,
    cateId: sticker.cateId,
    type: sticker.type,
    text: sticker.text || null,
    previewUrl:
      sticker.stickerWebpUrl ||
      sticker.stickerUrl ||
      sticker.stickerSpriteUrl ||
      null,
    staticUrl: sticker.stickerUrl || null,
    webpUrl: sticker.stickerWebpUrl || null,
    spriteUrl: sticker.stickerSpriteUrl || null,
    totalFrames,
    duration,
    animated: Boolean(
      sticker.stickerWebpUrl || (totalFrames !== null && totalFrames > 1),
    ),
  };
}

/** Compare decimal ids without losing precision through JavaScript Number. */
function compareOpaqueMessageIds(
  left: string | null,
  right: string | null,
): number {
  if (left === right) return 0;
  if (!left) return -1;
  if (!right) return 1;
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    if (left.length !== right.length) return left.length - right.length;
  }
  return left.localeCompare(right);
}
