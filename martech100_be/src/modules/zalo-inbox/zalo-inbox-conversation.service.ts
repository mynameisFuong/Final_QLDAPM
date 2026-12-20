import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ZALO_USABLE_STATUSES,
  isZaloStatusUsable,
} from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { collaborationCapabilities } from '../zalo-personal/zalo-collaboration-api';
import {
  ZALO_ALLOWED_MIME_TYPES,
  ZALO_FILE_BYTES,
  ZALO_MAX_FILES,
  ZALO_TOTAL_BYTES,
  ZALO_VOICE_BYTES,
  ZALO_VOICE_MAX_MS,
  ZALO_VOICE_MIME_TYPES,
} from './zalo-upload-validation';
import { ZaloCustomerIdentityResolver } from '../zalo-personal/zalo-customer-identity.resolver';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZALO_GROUP_MAX_MEMBERS_PER_REQUEST,
  ZaloPersonalConnector,
  ZaloPersonalSticker,
  ZaloPersonalThreadContext,
} from '../zalo-personal/zalo-personal.connector';
import { I18nContext } from 'nestjs-i18n';

const STICKER_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_STICKER_CACHE_ENTRIES = 100;
/** Type-ahead lookups that actually reach Zalo, per user per minute. */
const STICKER_LOOKUPS_PER_MINUTE = 30;

type CapabilityMode = 'SYNCED_TO_ZALO' | 'LOCAL_ONLY' | 'UNSUPPORTED';

interface StickerCacheEntry {
  expiresAt: number;
  items: ZaloPersonalSticker[];
}

interface SharedCursor {
  sentAt: string;
  id: string;
}

const CAPABILITIES: Record<
  string,
  {
    supported: boolean;
    mode: CapabilityMode;
    implementation: string;
  }
> = {
  profile: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'getUserInfo/getFriendRequestStatus/getFullAvatar/getGroupInfo',
  },
  alias: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'getAliasList/changeFriendAlias/removeFriendAlias',
  },
  sticker: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'searchSticker/getStickers/getStickersDetail/getStickerCategoryDetail; no unfiltered pack API',
  },
  stickerSuggestion: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'getStickers(keyword) + searchSticker, cached 1h',
  },
  stickerCatalog: {
    supported: false,
    mode: 'UNSUPPORTED',
    implementation:
      'zca-js 2.2 has no list-all-packs, recent or favourite sticker API',
  },
  voice: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'uploadAttachment + sendVoice(voiceUrl); AAC/M4A only, no transcoding',
  },
  emoji: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'Unicode text through sendMessage',
  },
  reply: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'sendMessage quote; requires original stored provider quoteData',
  },
  reaction: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'addReaction',
  },
  undo: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'undo with msgId + cliMsgId',
  },
  image: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'sendMessage attachment upload',
  },
  video: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'sendMessage/sendVideo',
  },
  file: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'sendMessage attachment upload',
  },
  link: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'plain URL/sendLink; received links are indexed from stored history',
  },
  pin: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'getPinConversations/setPinnedConversations',
  },
  mute: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'getMute/setMute',
  },
  unread: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'getUnreadMark/addUnreadMark/removeUnreadMark',
  },
  groupManagement: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'getGroupInfo/addUserToGroup/leaveGroup and zca-js group APIs',
  },
  sharedMedia: {
    supported: true,
    mode: 'LOCAL_ONLY',
    implementation: 'cursor query over indexed stored ZaloMessage history',
  },
  searchMessages: {
    supported: true,
    mode: 'LOCAL_ONLY',
    implementation: 'owner-scoped stored history search; no provider requests',
  },
  call: {
    supported: false,
    mode: 'UNSUPPORTED',
    implementation: 'zca-js 2.2 exposes no voice/video-call API',
  },
  reminder: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'zca-js createReminder/editReminder/removeReminder/getListReminder; C2 inbox routes',
  },
  forwarding: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'zca-js forwardMessage; text only, destination must be on source account',
  },
  location: {
    supported: false,
    mode: 'UNSUPPORTED',
    implementation: 'No dedicated location sender in zca-js 2.2',
  },
  contactCard: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation:
      'zca-js sendCard via conversations/:id/contact-card; provider message id required',
  },
  richText: {
    supported: true,
    mode: 'SYNCED_TO_ZALO',
    implementation: 'sendMessage styles; validated UTF-16 ranges, no HTML',
  },
};

@Injectable()
export class ZaloInboxConversationService {
  private readonly stickerCache = new Map<string, StickerCacheEntry>();
  private readonly stickerLookups = new Map<string, number[]>();
  private readonly discoveredStickers = new Map<
    string,
    Map<number, ZaloPersonalSticker>
  >();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly identities: ZaloCustomerIdentityResolver = new ZaloCustomerIdentityResolver(
      prisma,
    ),
    @Optional() private readonly state?: ZaloInboxStateService,
  ) {}

  getCapabilities() {
    const features = {
      ...CAPABILITIES,
      contactCard: {
        ...CAPABILITIES.contactCard,
        supported: Boolean(this.connector.sendContactCard),
        mode: this.connector.sendContactCard ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
      },
    };
    return {
      synchronization: {
        sessionScope: 'SINGLE_BACKEND_PROCESS',
        recoveryMaxAttempts: 5,
        recoveryBackoff: 'EXPONENTIAL_WITH_JITTER',
        authRequiredState: 'AUTH_REQUIRED',
        recoveryHistoryPagesPerKind: 3,
        automaticSendRetry: false,
        completeHistoryGuaranteed: false,
        sseReplay: false,
      },
      phaseC2: collaborationCapabilities(
        Boolean(this.connector.collaborationApi),
      ),
      phaseC1: {
        preferences: {
          mode: 'LOCAL',
          supported: true,
          perEmployee: true,
          timedMute: true,
        },
        nativeMutePin: {
          mode: this.connector.onReceipt ? 'NATIVE' : 'UNSUPPORTED',
          supported: Boolean(this.connector.onReceipt),
          explicitOptIn: true,
        },
        employeeRead: {
          mode: 'LOCAL',
          supported: true,
          sendsSeenToZalo: false,
        },
        messageReceipts: {
          mode: this.connector.onReceipt ? 'NATIVE' : 'UNSUPPORTED',
          supported: Boolean(this.connector.onReceipt),
          groupScope: 'OBSERVED_MEMBERS_ONLY',
          historyReplay: false,
          states: ['DELIVERED', 'SEEN'],
          timestampSource: 'LOCAL_OBSERVATION',
          missingReceiptMeans: 'UNKNOWN',
        },
        sendStatus: {
          mode: 'LOCAL',
          supported: true,
          requestIdRequired: true,
          states: ['SENDING', 'SENT', 'FAILED', 'UNCERTAIN'],
          sentMeans: 'PROVIDER_MESSAGE_ID_CONFIRMED',
          acceptedRequestMeansSent: false,
        },
      },
      features: (this.state
        ? {
            ...features,
            pin: {
              supported: true,
              mode: 'LOCAL_ONLY',
              implementation:
                'employee conversation preference; explicit native opt-in available',
            },
            mute: {
              supported: true,
              mode: 'LOCAL_ONLY',
              implementation:
                'persisted employee mute with expiry; explicit native opt-in available',
            },
            unread: {
              supported: true,
              mode: 'LOCAL_ONLY',
              implementation:
                'employee read watermark and independent unread marker; never sends customer seen',
            },
          }
        : features) as typeof CAPABILITIES,
      phaseA: {
        recallEveryone: { mode: 'NATIVE', supported: true },
        deleteOnlyMe: { mode: 'NATIVE', supported: true },
        forwardText: { mode: 'NATIVE', supported: true },
        forwardMedia: { mode: 'UNSUPPORTED', supported: false },
        forwardReference: { mode: 'UNSUPPORTED', supported: false },
        messagePin: { mode: 'LOCAL', supported: true },
        multiFileSend: {
          mode: 'NATIVE',
          supported: true,
          maxFiles: ZALO_MAX_FILES,
          maxFileBytes: ZALO_FILE_BYTES,
          maxFileBytesReason:
            'Giới hạn 1 GB theo Zalo; tệp vẫn được đệm trong RAM vì luồng gửi chưa streaming tới Zalo.',
          streamingToProvider: false,
          fiveGigabyteFilesSupported: false,
          maxTotalBytes: ZALO_TOTAL_BYTES,
          allowedMimeTypes: ZALO_ALLOWED_MIME_TYPES,
          phaseField: 'phase',
          phases: ['pending', 'uploading', 'sending', 'sent', 'failed'],
          sendingIncludesProviderUpload: true,
          concurrencyPerBatch: 1,
          maxActiveBatchesPerProcess: 2,
          validationEndpoint: '/api/v1/inbox/zalo/files/validate',
        },
      },
      phaseB1: {
        voiceSend: {
          mode: 'NATIVE',
          supported: true,
          maxBytes: ZALO_VOICE_BYTES,
          maxDurationMs: ZALO_VOICE_MAX_MS,
          allowedMimeTypes: ZALO_VOICE_MIME_TYPES,
          transcoding: false,
        },
        voiceReceive: { mode: 'NATIVE', supported: true },
        stickerSend: { mode: 'NATIVE', supported: true },
        stickerSearch: { mode: 'NATIVE', supported: true },
        stickerSuggest: { mode: 'NATIVE', supported: true, minQueryLength: 2 },
        stickerCategoryDetailById: { mode: 'NATIVE', supported: true },
        stickerCategoryList: { mode: 'UNSUPPORTED', supported: false },
        stickerFullCatalog: { mode: 'UNSUPPORTED', supported: false },
        stickerRecent: { mode: 'UNSUPPORTED', supported: false },
        stickerFavourites: { mode: 'UNSUPPORTED', supported: false },
        emojiText: { mode: 'NATIVE', supported: true },
      },
      phaseB2: {
        groupManagement: {
          mode: 'NATIVE',
          supported: true,
          create: true,
          addMembers: true,
          removeMembers: true,
          rename: true,
          avatar: true,
          info: true,
          memberCandidates: true,
          grantAdmin: true,
          revokeAdmin: true,
          adminRoleChangesRequireOwner: true,
          concurrencyScope: 'SINGLE_BACKEND_PROCESS',
          maxMembersPerRequest: ZALO_GROUP_MAX_MEMBERS_PER_REQUEST,
          memberSource: 'FRIEND_CACHE_SOURCE_ACCOUNT',
          providerMaxMembersKnownBeforeCreate: false,
          maxNameLength: 100,
          avatarMaxBytes: 5 * 1024 * 1024,
          avatarMimeTypes: ['image/jpeg'],
          confirmationRequired: true,
        },
        globalSearch: {
          mode: 'LOCAL',
          supported: true,
          source: 'SYNCED_LOCAL_DATA_ONLY',
          completeZaloHistory: false,
          resultTypes: ['FRIEND', 'GROUP', 'MESSAGE', 'IMAGE', 'VIDEO', 'FILE'],
          minQueryLength: 2,
          maxQueryLength: 100,
          maxPageSize: 50,
        },
      },
    };
  }

  async getProfile(userId: string, conversationId: string) {
    const identity = await this.identities.byConversation(
      userId,
      conversationId,
    );
    const profile = identity.profile;
    return {
      conversationId,
      threadId: profile.userId ?? profile.group!.groupId,
      source: 'LOCAL_CACHE',
      sourceAccountId: identity.sourceAccountId,
      avatarFallbackUrl: identity.avatarFallbackUrl,
      tags: identity.tags,
      dataStatus: identity.dataStatus,
      identity,
      profile,
      capabilities: {
        avatar: Boolean(profile.avatarUrl),
        displayName: Boolean(profile.displayName),
        alias: false,
        userId: Boolean(profile.userId),
        gender: profile.gender !== null,
        dateOfBirth: profile.dateOfBirth !== null,
        friendStatus: profile.isFriend !== null,
        phoneNumber: Boolean(profile.phoneNumber),
        cover: Boolean(profile.coverUrl),
        groupMetadata: profile.threadType === 'GROUP',
      },
    };
  }

  async getSettings(userId: string, conversationId: string) {
    const owned = await this.getOwnedConversation(
      userId,
      conversationId,
      !this.state,
    );
    const local = this.state
      ? await this.state.preferences(userId, conversationId)
      : null;
    const settings = local
      ? { ...local, mute: null, alias: null }
      : await this.connector.fetchConversationSettings(this.toContext(owned));
    return {
      conversationId,
      settings,
      capabilities: {
        pin: mode(local ? 'LOCAL_ONLY' : 'SYNCED_TO_ZALO', true),
        mute: mode(local ? 'LOCAL_ONLY' : 'SYNCED_TO_ZALO', true),
        unread: mode(local ? 'LOCAL_ONLY' : 'SYNCED_TO_ZALO', true),
        alias: mode(
          owned.threadType === 'USER' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'USER',
        ),
        groupMembers: mode(
          owned.threadType === 'GROUP' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'GROUP',
        ),
        groupAdmins: mode(
          owned.threadType === 'GROUP' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'GROUP',
        ),
        groupNameAvatar: mode(
          owned.threadType === 'GROUP' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'GROUP',
        ),
        addMember: mode(
          owned.threadType === 'GROUP' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'GROUP',
        ),
        leaveGroup: mode(
          owned.threadType === 'GROUP' ? 'SYNCED_TO_ZALO' : 'UNSUPPORTED',
          owned.threadType === 'GROUP',
        ),
      },
    };
  }

  async setPinned(userId: string, conversationId: string, pinned: boolean) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        pinned,
        syncToZalo: false,
      });
    const owned = await this.getOwnedConversation(userId, conversationId);
    await this.connector.setPinnedConversation(this.toContext(owned), pinned);
    const updated = await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: { pinnedAt: pinned ? new Date() : null },
      select: { pinnedAt: true },
    });
    return {
      conversationId,
      pinned,
      pinnedAt: updated.pinnedAt?.toISOString() ?? null,
      mode: 'SYNCED_TO_ZALO',
    };
  }

  async setMuted(
    userId: string,
    conversationId: string,
    muted: boolean,
    durationSeconds?: number,
  ) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        muted,
        durationSeconds,
        syncToZalo: false,
      });
    const owned = await this.getOwnedConversation(userId, conversationId);
    await this.connector.setMutedConversation(
      this.toContext(owned),
      muted,
      durationSeconds,
    );
    return {
      conversationId,
      muted,
      durationSeconds: durationSeconds ?? null,
      mode: 'SYNCED_TO_ZALO',
    };
  }

  async setUnread(userId: string, conversationId: string, unread: boolean) {
    if (this.state)
      return this.state.patch(userId, conversationId, {
        unread,
        syncToZalo: false,
      });
    const owned = await this.getOwnedConversation(userId, conversationId);
    await this.connector.setUnreadConversation(this.toContext(owned), unread);
    await this.prisma.zaloConversation.update({
      where: { id: conversationId },
      data: { unreadCount: unread ? Math.max(1, owned.unreadCount) : 0 },
    });
    return {
      conversationId,
      unread,
      unreadCount: unread ? Math.max(1, owned.unreadCount) : 0,
      mode: 'SYNCED_TO_ZALO',
    };
  }

  async setAlias(userId: string, conversationId: string, alias: string | null) {
    const owned = await this.getOwnedConversation(userId, conversationId);
    const cleanAlias = alias?.trim() || null;
    await this.connector.setFriendAlias(this.toContext(owned), cleanAlias);
    if (cleanAlias) {
      await this.prisma.zaloConversation.update({
        where: { id: conversationId },
        data: { displayName: cleanAlias },
      });
    }
    return { conversationId, alias: cleanAlias, mode: 'SYNCED_TO_ZALO' };
  }

  async leaveGroup(userId: string, conversationId: string) {
    const owned = await this.getOwnedConversation(userId, conversationId);
    if (owned.threadType !== 'GROUP') {
      throw new BadRequestException(
        I18nContext.current()?.t('zalo.canOnlyLeaveGroup') ??
          'Chỉ có thể rời hội thoại nhóm.',
      );
    }
    await this.connector.leaveGroup(this.toContext(owned));
    await this.prisma.zaloConversation.deleteMany({
      where: { id: conversationId, account: { userId } },
    });
    return { conversationId, left: true, mode: 'SYNCED_TO_ZALO' };
  }

  async deleteConversation(userId: string, conversationId: string) {
    const owned = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        id: true,
        threadId: true,
        threadType: true,
        account: {
          select: {
            id: true,
            connectionId: true,
            externalUserId: true,
            status: true,
          },
        },
      },
    });
    if (!owned) {
      throw new NotFoundException('Không tìm thấy cuộc trò chuyện.');
    }

    let syncedToZalo = false;
    if (
      owned.account.connectionId &&
      owned.account.status === 'CONNECTED' &&
      this.connector.deleteChat
    ) {
      const latestMessage = await this.prisma.zaloMessage.findFirst({
        where: { conversationId: owned.id },
        orderBy: { sentAt: 'desc' },
        select: {
          zaloMessageId: true,
          clientMessageId: true,
          senderId: true,
          isFromSelf: true,
        },
      });
      if (latestMessage?.zaloMessageId) {
        const ownerId = latestMessage.isFromSelf
          ? (owned.account.externalUserId ?? '')
          : (latestMessage.senderId ?? owned.threadId);
        const cliMsgId =
          latestMessage.clientMessageId ?? latestMessage.zaloMessageId;
        if (ownerId && cliMsgId) {
          await this.connector.deleteChat(
            {
              connectionId: owned.account.connectionId,
              threadId: owned.threadId,
              threadType: owned.threadType,
            },
            {
              ownerId,
              cliMsgId,
              globalMsgId: latestMessage.zaloMessageId,
            },
          );
          syncedToZalo = true;
        }
      }
    }

    await this.prisma.zaloConversation.deleteMany({
      where: { id: conversationId, account: { userId } },
    });

    return {
      conversationId,
      deleted: true,
      mode: syncedToZalo ? 'SYNCED_TO_ZALO' : 'LOCAL_ONLY',
    };
  }

  async getShared(
    userId: string,
    conversationId: string,
    options: {
      cursor?: string;
      limit: number;
      type?: 'images' | 'videos' | 'files' | 'links';
      from?: string;
      to?: string;
    },
  ) {
    const owned = await this.getOwnedConversation(
      userId,
      conversationId,
      false,
    );
    if (
      options.from &&
      options.to &&
      new Date(options.from) > new Date(options.to)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidTimeRange'),
      );
    const cursor = options.cursor ? decodeCursor(options.cursor) : null;
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversationId,
        undoneAt: null,
        hiddenForSelfAt: null,
        sentAt: {
          ...(options.from ? { gte: new Date(options.from) } : {}),
          ...(options.to ? { lte: new Date(options.to) } : {}),
        },
        OR: [
          { attachment: { not: Prisma.DbNull } },
          { body: { contains: 'http' } },
        ],
        ...(cursor
          ? {
              AND: [
                {
                  OR: [
                    { sentAt: { lt: new Date(cursor.sentAt) } },
                    { sentAt: new Date(cursor.sentAt), id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: options.limit + 1,
      select: {
        id: true,
        zaloMessageId: true,
        messageType: true,
        body: true,
        attachment: true,
        sentAt: true,
        senderId: true,
        senderName: true,
        isFromSelf: true,
      },
    });
    const hasMore = rows.length > options.limit;
    const page = rows.slice(0, options.limit);
    const result = { images: [], videos: [], files: [], links: [] } as Record<
      'images' | 'videos' | 'files' | 'links',
      Array<Record<string, unknown>>
    >;
    for (const row of page) {
      for (const item of mapSharedMessage(row))
        if (!options.type || options.type === item.bucket)
          result[item.bucket].push(item.value);
    }
    const last = page.at(-1);
    return {
      ...result,
      sourceAccountId: owned.accountId,
      pagination: {
        limit: options.limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeCursor({ sentAt: last.sentAt.toISOString(), id: last.id })
            : null,
      },
    };
  }

  async searchMessages(
    userId: string,
    conversationId: string,
    options: {
      q: string;
      senderId?: string;
      cursor?: string;
      limit: number;
      from?: string;
      to?: string;
    },
  ) {
    const owned = await this.getOwnedConversation(
      userId,
      conversationId,
      false,
    );
    const q = options.q.trim();
    if (!q)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.enterSearchContent'),
      );
    if (
      options.from &&
      options.to &&
      new Date(options.from) > new Date(options.to)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidTimeRange'),
      );
    const cursor = options.cursor ? decodeCursor(options.cursor) : null;
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversationId,
        undoneAt: null,
        hiddenForSelfAt: null,
        body: { contains: q },
        ...(options.senderId ? { senderId: options.senderId } : {}),
        sentAt: {
          ...(options.from ? { gte: new Date(options.from) } : {}),
          ...(options.to ? { lte: new Date(options.to) } : {}),
        },
        ...(cursor
          ? {
              AND: [
                {
                  OR: [
                    { sentAt: { lt: new Date(cursor.sentAt) } },
                    { sentAt: new Date(cursor.sentAt), id: { lt: cursor.id } },
                  ],
                },
              ],
            }
          : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: options.limit + 1,
      select: {
        id: true,
        zaloMessageId: true,
        body: true,
        sentAt: true,
        senderId: true,
        senderName: true,
        messageType: true,
      },
    });
    const page = rows.slice(0, options.limit),
      last = page.at(-1),
      hasMore = rows.length > options.limit;
    return {
      source: 'DATABASE',
      sourceAccountId: owned.accountId,
      conversationId,
      messages: page.map((row) => ({
        ...row,
        messageId: row.id,
        location: {
          conversationId,
          messageId: row.id,
          sentAt: row.sentAt.toISOString(),
        },
      })),
      pagination: {
        hasMore,
        limit: options.limit,
        nextCursor:
          hasMore && last
            ? encodeCursor({ sentAt: last.sentAt.toISOString(), id: last.id })
            : null,
      },
    };
  }

  async searchStickers(
    userId: string,
    accountId: string | undefined,
    query: string,
    limit: number,
  ) {
    const account = await this.getStickerAccount(userId, accountId);
    const normalized = query.trim();
    if (!normalized)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.qMustNotBeEmpty'),
      );
    const cacheKey = `${account.connectionId}:search:${normalized.toLocaleLowerCase('vi')}:${limit}`;
    const items = await this.fromStickerCache(cacheKey, () => {
      this.countStickerLookup(userId);
      return this.connector.searchStickers(
        account.connectionId,
        normalized,
        limit,
      );
    });
    this.rememberStickers(account.connectionId, items);
    return {
      query: normalized,
      items,
      count: items.length,
      source: 'ZALO_SEARCH',
      cached: this.stickerCache.get(cacheKey)?.expiresAt !== undefined,
    };
  }

  async getStickerCategory(
    userId: string,
    accountId: string | undefined,
    cateId: number,
  ) {
    const account = await this.getStickerAccount(userId, accountId);
    const cacheKey = `${account.connectionId}:category:${cateId}`;
    const items = await this.fromStickerCache(cacheKey, () =>
      this.connector.getStickerCategory(account.connectionId, cateId),
    );
    this.rememberStickers(account.connectionId, items);
    return {
      cateId,
      items,
      count: items.length,
      source: 'ZALO_CATEGORY_DETAIL',
    };
  }

  async sendSticker(
    userId: string,
    conversationId: string,
    sticker: Pick<ZaloPersonalSticker, 'id' | 'cateId' | 'type'>,
  ) {
    const owned = await this.getOwnedConversation(userId, conversationId);
    const result = await this.connector.sendSticker({
      ...this.toContext(owned),
      sticker,
    });
    return {
      sent: Boolean(result.messageId),
      messageId: result.messageId,
      mode: 'SYNCED_TO_ZALO',
    };
  }

  /**
   * Lightweight type-ahead for the composer: the same Zalo keyword lookup as
   * search, trimmed to what a suggestion strip renders.
   */
  async suggestStickers(
    userId: string,
    accountId: string | undefined,
    query: string,
    limit: number,
  ) {
    const found = await this.searchStickers(userId, accountId, query, limit);
    return {
      query: found.query,
      items: found.items.slice(0, limit).map((sticker) => ({
        id: sticker.id,
        cateId: sticker.cateId,
        type: sticker.type,
        text: sticker.text,
        previewUrl: sticker.previewUrl,
      })),
      source: 'ZALO_SUGGEST',
      minQueryLength: 2,
      cacheTtlMs: STICKER_CACHE_TTL_MS,
    };
  }

  async getStickerCatalog(
    userId: string,
    accountId?: string,
    query?: string,
    limit = 50,
  ) {
    if (query?.trim())
      return this.searchStickers(userId, accountId, query, limit);
    const account = await this.getStickerAccount(userId, accountId);
    const items = [
      ...(this.discoveredStickers.get(account.connectionId)?.values() ?? []),
    ];
    return {
      items: items.slice(0, limit),
      count: Math.min(items.length, limit),
      discoveredTotal: items.length,
      source: 'DISCOVERED_CACHE',
      capabilities: {
        unfilteredCatalog: false,
        reason: 'zca-js 2.2 does not expose a Zalo pack/category-list endpoint',
        search: true,
        categoryDetailById: true,
        recent: false,
        favourites: false,
      },
    };
  }

  async getStickerCategories(userId: string, accountId?: string) {
    const account = await this.getStickerAccount(userId, accountId);
    const grouped = new Map<number, ZaloPersonalSticker[]>();
    for (const sticker of this.discoveredStickers
      .get(account.connectionId)
      ?.values() ?? []) {
      const group = grouped.get(sticker.cateId) ?? [];
      group.push(sticker);
      grouped.set(sticker.cateId, group);
    }
    return {
      categories: [...grouped.entries()].map(([cateId, stickers]) => ({
        cateId,
        discoveredStickerCount: stickers.length,
        previewUrl:
          stickers.find((item) => item.previewUrl)?.previewUrl ?? null,
      })),
      capabilities: {
        unfilteredCategoryList: false,
        categoryDetailById: true,
        recent: false,
        favourites: false,
      },
    };
  }

  private async getOwnedConversation(
    userId: string,
    conversationId: string,
    requireConnected = true,
  ) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: {
        id: true,
        accountId: true,
        threadId: true,
        threadType: true,
        displayName: true,
        avatarUrl: true,
        unreadCount: true,
        account: { select: { connectionId: true, status: true } },
      },
    });
    if (!conversation)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    if (
      requireConnected &&
      (!conversation.account.connectionId ||
        !isZaloStatusUsable(conversation.account.status))
    ) {
      throw new ServiceUnavailableException(
        'Nick Zalo của hội thoại chưa kết nối.',
      );
    }
    return conversation;
  }

  private toContext(
    owned: Awaited<ReturnType<typeof this.getOwnedConversation>>,
  ): ZaloPersonalThreadContext {
    return {
      connectionId: owned.account.connectionId!,
      threadId: owned.threadId,
      threadType: owned.threadType,
    };
  }

  private async getStickerAccount(userId: string, accountId?: string) {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: {
        userId,
        // A reconnecting nick still owns its sticker catalogue; excluding it
        // would fail the request for a state that resolves on its own.
        status: { in: [...ZALO_USABLE_STATUSES] },
        connectionId: { not: null },
        ...(accountId ? { id: accountId } : {}),
      },
      select: { id: true, connectionId: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    if (!account?.connectionId) {
      throw new ServiceUnavailableException('Không có nick Zalo đang kết nối.');
    }
    return { accountId: account.id, connectionId: account.connectionId };
  }

  /** Only cache misses count: a repeated keyword never reaches Zalo. */
  private countStickerLookup(userId: string) {
    const now = Date.now();
    const recent = (this.stickerLookups.get(userId) ?? []).filter(
      (at) => now - at < 60_000,
    );
    if (recent.length >= STICKER_LOOKUPS_PER_MINUTE)
      throw new HttpException(
        I18nContext.current()!.t('zalo.stickerSearchTooFast'),
        429,
      );
    this.stickerLookups.set(userId, [...recent, now]);
    if (this.stickerLookups.size > 1000)
      this.stickerLookups.delete(this.stickerLookups.keys().next().value!);
  }

  private async fromStickerCache(
    key: string,
    load: () => Promise<ZaloPersonalSticker[]>,
  ): Promise<ZaloPersonalSticker[]> {
    const cached = this.stickerCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.items;
    const items = await load();
    if (this.stickerCache.size >= MAX_STICKER_CACHE_ENTRIES) {
      const oldest = this.stickerCache.keys().next().value as
        string | undefined;
      if (oldest) this.stickerCache.delete(oldest);
    }
    this.stickerCache.set(key, {
      items,
      expiresAt: Date.now() + STICKER_CACHE_TTL_MS,
    });
    return items;
  }

  private rememberStickers(connectionId: string, items: ZaloPersonalSticker[]) {
    const discovered = this.discoveredStickers.get(connectionId) ?? new Map();
    for (const item of items) discovered.set(item.id, item);
    this.discoveredStickers.set(connectionId, discovered);
  }
}

function mode(modeValue: CapabilityMode, supported: boolean) {
  return { mode: modeValue, supported };
}

function encodeCursor(cursor: SharedCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor(value: string): SharedCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as SharedCursor;
    if (!parsed.id || Number.isNaN(new Date(parsed.sentAt).getTime()))
      throw new Error();
    return parsed;
  } catch {
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.invalidSharedItemsCursor'),
    );
  }
}

type SharedRow = {
  id: string;
  zaloMessageId: string;
  messageType: string | null;
  body: string | null;
  attachment: Prisma.JsonValue | null;
  sentAt: Date;
  senderId: string | null;
  senderName: string | null;
  isFromSelf: boolean;
};

export function mapSharedMessage(row: SharedRow) {
  const attachment = asRecord(row.attachment);
  const urls = collectUrls(row.attachment);
  const filename = firstString(attachment, [
    'fileName',
    'filename',
    'title',
    'name',
  ]);
  const mime = firstString(attachment, [
    'mimeType',
    'mimetype',
    'contentType',
    'type',
  ]);
  const size = firstNumber(attachment, ['fileSize', 'filesize', 'size']);
  const thumbnail = firstString(attachment, [
    'thumbnailUrl',
    'thumbnail',
    'thumb',
    'thumbUrl',
    'previewUrl',
  ]);
  const primaryUrl =
    firstString(attachment, [
      'hdUrl',
      'fileUrl',
      'videoUrl',
      'photoUrl',
      'url',
      'href',
    ]) ??
    urls[0] ??
    null;
  const common = {
    mimeType: mime,
    messageId: row.id,
    zaloMessageId: row.zaloMessageId,
    timestamp: row.sentAt.toISOString(),
    sender: {
      id: row.senderId,
      name: row.senderName,
      isFromSelf: row.isFromSelf,
    },
  };
  const hint =
    `${row.messageType ?? ''} ${mime ?? ''} ${filename ?? ''} ${primaryUrl ?? ''}`.toLowerCase();
  const results: Array<{
    bucket: 'images' | 'videos' | 'files' | 'links';
    value: Record<string, unknown>;
  }> = [];
  if (
    primaryUrl &&
    /(^|[\s/.])(image|photo|jpg|jpeg|png|gif|webp|bmp)([\s/.?]|$)/.test(hint) &&
    !hint.includes('sticker')
  ) {
    results.push({
      bucket: 'images',
      value: {
        ...common,
        url: primaryUrl,
        thumbnail,
        filename,
        filesize: size,
      },
    });
  } else if (
    primaryUrl &&
    /(^|[\s/.])(video|mp4|mov|m4v|webm)([\s/.?]|$)/.test(hint)
  ) {
    results.push({
      bucket: 'videos',
      value: {
        ...common,
        url: primaryUrl,
        thumbnail,
        filename,
        filesize: size,
      },
    });
  } else if (
    primaryUrl &&
    (filename || /file|pdf|doc|xls|ppt|zip|rar|audio|voice/.test(hint))
  ) {
    results.push({
      bucket: 'files',
      value: {
        ...common,
        url: primaryUrl,
        thumbnail,
        filename,
        filesize: size,
      },
    });
  }
  const bodyUrls = row.body?.match(/https?:\/\/[^\s<>"']+/g) ?? [];
  const linkUrls = [
    ...new Set([...bodyUrls, ...urls.filter((url) => !isMediaUrl(url))]),
  ];
  for (const url of linkUrls) {
    results.push({
      bucket: 'links',
      value: { ...common, url, thumbnail, title: filename ?? row.body },
    });
  }
  return results;
}

function asRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys)
    if (typeof record[key] === 'string' && record[key])
      return record[key] as string;
  return null;
}

function firstNumber(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    if (record[key] === null || record[key] === undefined || record[key] === '')
      continue;
    const value = Number(record[key]);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

function collectUrls(value: unknown): string[] {
  const result: string[] = [];
  const visit = (candidate: unknown) => {
    if (typeof candidate === 'string') {
      if (/^https?:\/\//i.test(candidate)) result.push(candidate);
      else {
        try {
          const parsed = JSON.parse(candidate) as unknown;
          if (parsed !== candidate) visit(parsed);
        } catch {}
      }
    } else if (Array.isArray(candidate)) candidate.forEach(visit);
    else if (candidate && typeof candidate === 'object')
      Object.values(candidate).forEach(visit);
  };
  visit(value);
  return [...new Set(result)];
}

function isMediaUrl(url: string) {
  return /\.(?:jpe?g|png|gif|webp|bmp|mp4|mov|m4v|webm|pdf|docx?|xlsx?|pptx?|zip|rar)(?:\?|$)/i.test(
    url,
  );
}
