import { ZaloRecoveryPolicy } from './zalo-recovery-policy';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Credentials } from 'zca-js';
import { ZaloPersonalConnectionManager } from './zalo-personal-connection.manager';
import {
  ZaloPersonalAddMemberResult,
  ZaloGroupMutation,
  ZaloPersonalAlias,
  ZaloPersonalConnectionChallenge,
  ZaloPersonalConversationProfile,
  ZaloPersonalConversationSettings,
  ZaloPersonalConnector,
  ZaloPersonalConnectorContext,
  ZaloPersonalConnectorStatus,
  ZaloPersonalContact,
  ZaloPersonalDeleteChatLastMessage,
  ZaloPersonalFriendRequestOutcome,
  ZaloPersonalFriendRequestStatus,
  ZaloPersonalReceivedFriendRequest,
  ZaloPersonalGroupMember,
  ZaloPersonalGroupSummary,
  ZaloPersonalHistoryPage,
  ZaloPersonalIncomingMessage,
  ZaloPersonalMention,
  ZaloPersonalOutgoingAttachment,
  ZaloPersonalRecentInbox,
  ZaloPersonalReactionEvent,
  ZaloPersonalSeenEvent,
  ZaloPersonalSticker,
  ZaloPersonalThreadContext,
  ZaloPersonalThreadProfile,
  ZaloPersonalUndoEvent,
  ZaloThreadKind,
} from './zalo-personal.connector';

interface ZcaJsCredentialEnvelope {
  version: 1;
  provider: 'zca-js';
  data: Credentials;
}

@Injectable()
export class ZcaJsZaloPersonalConnector implements ZaloPersonalConnector {
  private readonly recovery = new Map<
    string,
    {
      policy: ZaloRecoveryPolicy;
      timer?: NodeJS.Timeout;
      pending?: Promise<ZaloPersonalConnectorStatus | null>;
    }
  >();
  private readonly stateListeners = new Set<
    (event: {
      userId: string;
      connectionId: string;
      state: import('./zalo-personal.connector').ZaloPersonalConnectionState;
    }) => void
  >();
  private readonly lastStates = new Map<string, string>();
  private readonly lifecycleQueues = new Map<string, Promise<void>>();
  onConnectionState(
    listener: Parameters<
      NonNullable<ZaloPersonalConnector['onConnectionState']>
    >[0],
  ) {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }
  private lifecycle(context: ZaloPersonalConnectorContext) {
    const original = context.lifecycle!;
    return {
      ...original,
      onStateChange: (
        change: import('./zalo-personal.connector').ZaloPersonalStateChange,
      ) => {
        const previous =
          this.lifecycleQueues.get(change.connectionId) ?? Promise.resolve();
        const task = previous
          .catch(() => undefined)
          .then(async () => {
            await original.onStateChange(change);
            if (this.lastStates.get(change.connectionId) !== change.state) {
              this.lastStates.set(change.connectionId, change.state);
              for (const listener of this.stateListeners)
                listener({ userId: context.userId, ...change });
            }
          });
        this.lifecycleQueues.set(change.connectionId, task);
        void task
          .finally(() => {
            if (this.lifecycleQueues.get(change.connectionId) === task)
              this.lifecycleQueues.delete(change.connectionId);
          })
          .catch(() => undefined);
        return task;
      },
    };
  }
  onModuleDestroy() {
    for (const [id, job] of this.recovery) {
      if (job.timer) clearTimeout(job.timer);
      this.manager.disconnect(id);
    }
    this.recovery.clear();
    this.stateListeners.clear();
    this.lastStates.clear();
    this.lifecycleQueues.clear();
  }
  onReceipt(
    listener: (
      event: import('./zalo-personal.connector').ZaloPersonalReceiptEvent,
    ) => void,
  ) {
    return this.manager.onReceipt(listener);
  }
  constructor(private readonly manager: ZaloPersonalConnectionManager) {}

  collaborationApi(connectionId: string) {
    return this.manager.collaborationApi(connectionId);
  }

  mutateGroup(connectionId: string, mutation: ZaloGroupMutation) {
    return this.manager.mutateGroup(connectionId, mutation);
  }

  listFriends(connectionId: string, count: number, page: number) {
    return this.manager.listFriends(connectionId, count, page);
  }

  startConnection(
    context: ZaloPersonalConnectorContext,
  ): Promise<ZaloPersonalConnectionChallenge> {
    if (!context.lifecycle) {
      throw new ServiceUnavailableException(
        'Zalo Personal lifecycle is not configured',
      );
    }
    return this.manager.start(context.userId, this.lifecycle(context));
  }

  async getConnectionStatus(
    context: ZaloPersonalConnectorContext,
  ): Promise<ZaloPersonalConnectorStatus | null> {
    const id = context.connectionId;
    if (!id) return null;
    let job = this.recovery.get(id);
    if (!job) {
      job = { policy: new ZaloRecoveryPolicy() };
      this.recovery.set(id, job);
    }
    const status = this.manager.getStatus(id);
    if (status?.state === 'AUTH_REQUIRED') {
      job.policy.authRequired = true;
      if (job.timer) clearTimeout(job.timer);
      job.timer = undefined;
      return { connected: false, state: 'AUTH_REQUIRED' };
    }
    if (status?.state === 'CONNECTED') {
      job.policy.connected();
      return { ...status, connected: true };
    }
    if (job.pending) return job.pending;
    if (job.policy.authRequired)
      return { connected: false, state: 'AUTH_REQUIRED' };
    if (status && !['ERROR', 'EXPIRED'].includes(status.state))
      return { ...status, connected: false };
    if (!context.credential || !context.lifecycle)
      return status ? { ...status, connected: false } : null;
    const schedule = () => {
      if (
        job!.timer ||
        job!.policy.attempts >= job!.policy.maxAttempts ||
        job!.policy.authRequired
      )
        return;
      job!.timer = setTimeout(
        () => {
          job!.timer = undefined;
          void this.getConnectionStatus(context).catch(() => undefined);
        },
        Math.max(1, job!.policy.nextAttemptAt - Date.now()),
      );
      job!.timer.unref();
    };
    if (!job.policy.canAttempt()) {
      schedule();
      return {
        connected: false,
        state:
          job.policy.attempts >= job.policy.maxAttempts
            ? 'ERROR'
            : 'RECONNECTING',
      };
    }
    job.policy.begin();
    this.manager.disconnect(id);
    const activeJob = job;
    const task = (async (): Promise<ZaloPersonalConnectorStatus> => {
      let credentials: Credentials;
      try {
        credentials = this.parseCredential(context.credential!);
      } catch {
        activeJob.policy.authRequired = true;
        await this.lifecycle(context).onStateChange({
          connectionId: id,
          state: 'AUTH_REQUIRED',
        });
        return { connected: false, state: 'AUTH_REQUIRED' };
      }
      const state = await this.manager.restore(
        context.userId,
        id,
        credentials,
        this.lifecycle(context),
      );
      if (this.recovery.get(id) !== activeJob)
        return { connected: false, state: 'DISCONNECTED' };
      if (state === 'CONNECTED') activeJob.policy.connected();
      else if (state === 'AUTH_REQUIRED') activeJob.policy.authRequired = true;
      else schedule();
      return { connected: state === 'CONNECTED', state };
    })();
    job.pending = task;
    try {
      return await task;
    } finally {
      if (job.pending === task) job.pending = undefined;
    }
  }

  disconnect(context: ZaloPersonalConnectorContext): Promise<void> {
    if (context.connectionId) {
      const job = this.recovery.get(context.connectionId);
      if (job?.timer) clearTimeout(job.timer);
      this.recovery.delete(context.connectionId);
      this.lastStates.delete(context.connectionId);
    }
    this.manager.disconnect(context.connectionId);
    return Promise.resolve();
  }

  onMessage(
    listener: (message: ZaloPersonalIncomingMessage) => void,
  ): () => void {
    return this.manager.onMessage(listener);
  }

  onUndo(listener: (event: ZaloPersonalUndoEvent) => void): () => void {
    return this.manager.onUndo(listener);
  }

  onReaction(listener: (event: ZaloPersonalReactionEvent) => void): () => void {
    return this.manager.onReaction(listener);
  }

  onSeen(listener: (event: ZaloPersonalSeenEvent) => void): () => void {
    return this.manager.onSeen(listener);
  }

  addReaction(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
      icon: string;
    },
  ): Promise<void> {
    return this.manager.addReaction(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.messageId,
      context.clientMessageId,
      context.icon,
    );
  }

  undoMessage(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
    },
  ): Promise<void> {
    return this.manager.undoMessage(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.messageId,
      context.clientMessageId,
    );
  }

  deleteMessageForMe(
    context: ZaloPersonalThreadContext & {
      messageId: string;
      clientMessageId: string;
      senderId: string;
    },
  ): Promise<void> {
    return this.manager.deleteMessageForMe(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.messageId,
      context.clientMessageId,
      context.senderId,
    );
  }

  forwardText(
    context: ZaloPersonalThreadContext & { text: string },
  ): Promise<{ messageId: string }> {
    return this.manager.forwardText(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.text,
    );
  }

  sendVoice(
    context: ZaloPersonalThreadContext & {
      attachment: ZaloPersonalOutgoingAttachment;
    },
  ): Promise<{ messageId: string; voiceUrl: string }> {
    return this.manager.sendVoice(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.attachment,
    );
  }

  sendMessage(
    context: ZaloPersonalThreadContext & {
      text: string;
      attachment?: ZaloPersonalOutgoingAttachment;
      quote?: import('zca-js').SendMessageQuote;
      mentions?: ZaloPersonalMention[];
      styles?: import('zca-js').Style[];
    },
  ): Promise<{ messageId: string | null }> {
    return this.manager.sendMessage(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.text,
      context.attachment,
      context.quote,
      context.mentions,
      context.styles,
    );
  }

  sendContactCard(
    context: ZaloPersonalThreadContext & {
      contactUserId: string;
      phoneNumber?: string;
    },
  ) {
    return this.manager.sendContactCard(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.contactUserId,
      context.phoneNumber,
    );
  }

  sendSticker(
    context: ZaloPersonalThreadContext & {
      sticker: Pick<ZaloPersonalSticker, 'id' | 'cateId' | 'type'>;
    },
  ): Promise<{ messageId: string | null }> {
    return this.manager.sendSticker(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.sticker,
    );
  }

  fetchThreadProfile(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalThreadProfile | null> {
    return this.manager.fetchThreadProfile(
      context.connectionId,
      context.threadId,
      context.threadType,
    );
  }

  fetchOwnProfile(
    connectionId: string,
  ): Promise<ZaloPersonalThreadProfile | null> {
    return this.manager.fetchOwnProfile(connectionId);
  }

  fetchConversationProfile(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalConversationProfile | null> {
    return this.manager.fetchConversationProfile(
      context.connectionId,
      context.threadId,
      context.threadType,
    );
  }

  fetchConversationSettings(
    context: ZaloPersonalThreadContext,
  ): Promise<ZaloPersonalConversationSettings> {
    return this.manager.fetchConversationSettings(
      context.connectionId,
      context.threadId,
      context.threadType,
    );
  }

  setPinnedConversation(
    context: ZaloPersonalThreadContext,
    pinned: boolean,
  ): Promise<void> {
    return this.manager.setPinnedConversation(
      context.connectionId,
      context.threadId,
      context.threadType,
      pinned,
    );
  }

  setMutedConversation(
    context: ZaloPersonalThreadContext,
    muted: boolean,
    durationSeconds?: number,
  ): Promise<void> {
    return this.manager.setMutedConversation(
      context.connectionId,
      context.threadId,
      context.threadType,
      muted,
      durationSeconds,
    );
  }

  setUnreadConversation(
    context: ZaloPersonalThreadContext,
    unread: boolean,
  ): Promise<void> {
    return this.manager.setUnreadConversation(
      context.connectionId,
      context.threadId,
      context.threadType,
      unread,
    );
  }

  setFriendAlias(
    context: ZaloPersonalThreadContext,
    alias: string | null,
  ): Promise<void> {
    return this.manager.setFriendAlias(
      context.connectionId,
      context.threadId,
      context.threadType,
      alias,
    );
  }

  leaveGroup(context: ZaloPersonalThreadContext): Promise<void> {
    return this.manager.leaveGroup(
      context.connectionId,
      context.threadId,
      context.threadType,
    );
  }

  searchStickers(
    connectionId: string,
    query: string,
    limit: number,
  ): Promise<ZaloPersonalSticker[]> {
    return this.manager.searchStickers(connectionId, query, limit);
  }

  getStickerCategory(
    connectionId: string,
    cateId: number,
  ): Promise<ZaloPersonalSticker[]> {
    return this.manager.getStickerCategory(connectionId, cateId);
  }

  listGroups(
    connectionId: string,
    groupIds?: string[],
  ): Promise<ZaloPersonalGroupSummary[]> {
    return this.manager.listGroups(connectionId, groupIds);
  }

  listAliases(connectionId: string): Promise<ZaloPersonalAlias[]> {
    return this.manager.listAliases(connectionId);
  }

  fetchRecentInbox(connectionId: string): Promise<ZaloPersonalRecentInbox> {
    return this.manager.fetchRecentInbox(connectionId);
  }

  fetchGroupMembers(
    connectionId: string,
    groupId: string,
  ): Promise<ZaloPersonalGroupMember[] | null> {
    return this.manager.fetchGroupMembers(connectionId, groupId);
  }

  fetchOldMessages(
    connectionId: string,
    threadType: ZaloThreadKind,
    lastMessageId?: string | null,
  ): Promise<ZaloPersonalIncomingMessage[]> {
    return this.manager.fetchOldMessages(
      connectionId,
      threadType,
      lastMessageId,
    );
  }

  fetchConversationHistory(
    context: ZaloPersonalThreadContext & {
      beforeMessageId?: string | null;
      limit?: number;
    },
  ): Promise<ZaloPersonalHistoryPage> {
    return this.manager.fetchConversationHistory(
      context.connectionId,
      context.threadId,
      context.threadType,
      context.beforeMessageId,
      context.limit,
    );
  }

  findContactByPhone(
    connectionId: string,
    phoneNumber: string,
    options?: { rawErrors?: boolean; includeFriendship?: boolean },
  ): Promise<ZaloPersonalContact | null> {
    return this.manager.findContactByPhone(connectionId, phoneNumber, options);
  }

  getFriendRequestStatus(
    connectionId: string,
    userId: string,
  ): Promise<ZaloPersonalFriendRequestStatus | null> {
    return this.manager.getFriendRequestStatus(connectionId, userId);
  }

  sendFriendRequest(
    connectionId: string,
    userId: string,
    message: string,
  ): Promise<ZaloPersonalFriendRequestOutcome> {
    return this.manager.sendFriendRequest(connectionId, userId, message);
  }

  listReceivedFriendRequests(
    connectionId: string,
  ): Promise<ZaloPersonalReceivedFriendRequest[]> {
    return this.manager.listReceivedFriendRequests(connectionId);
  }

  acceptFriendRequest(connectionId: string, userId: string): Promise<void> {
    return this.manager.acceptFriendRequest(connectionId, userId);
  }

  rejectFriendRequest(connectionId: string, userId: string): Promise<void> {
    return this.manager.rejectFriendRequest(connectionId, userId);
  }

  removeFriend(connectionId: string, userId: string): Promise<void> {
    return this.manager.removeFriend(connectionId, userId);
  }

  deleteChat(
    context: ZaloPersonalThreadContext,
    lastMessage: ZaloPersonalDeleteChatLastMessage,
  ): Promise<void> {
    return this.manager.deleteChat(
      context.connectionId,
      context.threadId,
      context.threadType,
      lastMessage,
    );
  }

  addGroupMembers(
    connectionId: string,
    groupId: string,
    memberIds: string[],
  ): Promise<ZaloPersonalAddMemberResult> {
    return this.manager.addGroupMembers(connectionId, groupId, memberIds);
  }

  private parseCredential(serialized: string): Credentials {
    try {
      const envelope = JSON.parse(serialized) as ZcaJsCredentialEnvelope;
      if (
        envelope.version !== 1 ||
        envelope.provider !== 'zca-js' ||
        !Array.isArray(envelope.data?.cookie) ||
        typeof envelope.data.imei !== 'string' ||
        envelope.data.imei.length === 0 ||
        typeof envelope.data.userAgent !== 'string' ||
        envelope.data.userAgent.length === 0
      ) {
        throw new Error('Invalid credential envelope');
      }
      return envelope.data;
    } catch {
      throw new ServiceUnavailableException(
        'Stored Zalo Personal credential is invalid',
      );
    }
  }
}
