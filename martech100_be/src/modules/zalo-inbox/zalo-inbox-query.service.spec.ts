import { ZaloInboxQueryService } from './zalo-inbox-query.service';

describe('ZaloInboxQueryService', () => {
  const conversationStore = { findMany: jest.fn() };
  const prisma = { zaloConversation: conversationStore } as never;
  const notifications = { upsertUnread: jest.fn(), create: jest.fn() } as never;
  const identities = {
    batch: jest.fn().mockResolvedValue(new Map()),
    byConversation: jest.fn().mockResolvedValue(undefined),
  };
  const service = new ZaloInboxQueryService(
    prisma,
    notifications,
    identities as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('searches linked nick names before paging conversations', async () => {
    conversationStore.findMany.mockResolvedValue([]);
    await service.listConversations('user-1', { q: 'Nick Demo', limit: 25 });
    expect(conversationStore.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { account: { displayName: { contains: 'Nick Demo' } } },
          ]),
        }),
        take: 26,
      }),
    );
  });

  it('pushes unreadOnly filtering down to SQL even when limit is omitted and skips messages when includeMessages is false', async () => {
    const scopedPrisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'unread-1' }]),
      zaloConversation: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const query = new ZaloInboxQueryService(
      scopedPrisma as never,
      notifications,
      identities as never,
      { resolveSenders: jest.fn().mockResolvedValue(new Map()) } as never,
    );

    await query.listConversations('user-1', {
      unreadOnly: true,
      includeMessages: false,
    });

    expect(scopedPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(scopedPrisma.zaloConversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['unread-1'] },
        }),
        include: expect.objectContaining({
          messages: expect.objectContaining({ take: 0 }),
        }),
      }),
    );

    scopedPrisma.$queryRaw.mockResolvedValueOnce([]);
    scopedPrisma.zaloConversation.findMany.mockClear();
    const empty = await query.listConversations('user-1', { unreadOnly: true });
    expect(empty).toEqual({
      conversations: [],
      hasMore: false,
      unreadTotal: 0,
    });
    expect(scopedPrisma.zaloConversation.findMany).not.toHaveBeenCalled();
  });

  it('uses a deterministic cursor for messages sharing a timestamp without a COUNT query', async () => {
    const sentAt = new Date('2026-10-15T00:00:00Z');
    const store = {
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'conv',
          accountId: 'nick',
          threadId: 'peer',
          threadType: 'USER',
        }),
      },
      zaloMessage: {
        findMany: jest.fn().mockResolvedValue(
          ['c', 'b', 'a'].map((id) => ({
            id,
            sentAt,
            reactions: [],
            pins: [],
            quoteData: null,
          })),
        ),
      },
    };
    const query = new ZaloInboxQueryService(
      store as never,
      notifications,
      identities as never,
      { resolveSenders: jest.fn().mockResolvedValue(new Map()) } as never,
    );
    const result = await query.getOlderMessages(
      'owner',
      'conv',
      sentAt,
      2,
      'd',
    );
    expect(result.messages.map((message) => message.messageId)).toEqual([
      'b',
      'c',
    ]);
    expect(result.nextCursor).toEqual({
      before: sentAt.toISOString(),
      beforeId: 'b',
    });
    expect(store.zaloMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversationId: 'conv',
          OR: [{ sentAt: { lt: sentAt } }, { sentAt, id: { lt: 'd' } }],
        }),
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        take: 3,
      }),
    );
  });

  it('hides legacy membership-only groups not touched by the current inbox sync', async () => {
    const lastSyncedAt = new Date('2026-10-07T10:00:00.000Z');
    conversationStore.findMany.mockResolvedValue([
      conversation({
        id: 'current-user',
        threadType: 'USER',
        updatedAt: lastSyncedAt,
        lastSyncedAt,
      }),
      conversation({
        id: 'legacy-group',
        threadType: 'GROUP',
        updatedAt: new Date('2026-10-06T10:00:00.000Z'),
        lastSyncedAt,
      }),
    ]);

    const result = await service.listConversations('user-1');

    expect(result.conversations.map((item) => item.conversationId)).toEqual([
      'current-user',
    ]);
  });

  it('keeps real 1-1 and active group conversations visible after lastSyncedAt advances', async () => {
    const lastSyncedAt = new Date('2026-12-01T17:19:00.000Z');
    const olderTime = new Date('2026-12-01T15:08:00.000Z');
    const userChat = conversation({
      id: 'older-user',
      threadType: 'USER',
      updatedAt: olderTime,
      lastSyncedAt,
    });
    const activeGroup = {
      ...conversation({
        id: 'active-group',
        threadType: 'GROUP',
        updatedAt: olderTime,
        lastSyncedAt,
      }),
      lastMessageAt: olderTime,
      _count: { messages: 5 },
    };
    const emptyLegacyGroup = conversation({
      id: 'empty-legacy-group',
      threadType: 'GROUP',
      updatedAt: olderTime,
      lastSyncedAt,
    });
    conversationStore.findMany.mockResolvedValue([
      userChat,
      activeGroup,
      emptyLegacyGroup,
    ]);

    const result = await service.listConversations('user-1');

    expect(result.conversations.map((item) => item.conversationId)).toEqual([
      'older-user',
      'active-group',
    ]);
  });

  it("exposes the account's full status, not a collapsed connected/disconnected boolean", async () => {
    const lastSyncedAt = new Date('2026-10-07T10:00:00.000Z');
    const reconnectingConversation = conversation({
      id: 'mid-relogin',
      threadType: 'USER',
      updatedAt: lastSyncedAt,
      lastSyncedAt,
    });
    reconnectingConversation.account.status = 'RECONNECTING';
    conversationStore.findMany.mockResolvedValue([reconnectingConversation]);

    const result = await service.listConversations('user-1');

    expect(result.conversations[0].account).toMatchObject({
      status: 'reconnecting',
    });
    expect(result.conversations[0].account).not.toHaveProperty('connected');
  });

  it('exposes sender avatar fields without using group avatar as sender avatar', async () => {
    const members = {
      resolveSenders: jest.fn().mockResolvedValue(
        new Map([
          [
            'account-1:GROUP:group-thread:peer',
            {
              userId: 'peer',
              displayName: 'Member',
              avatarUrl: 'https://example.com/member.jpg',
              sourceAccountId: 'account-1',
              source: 'GROUP_CACHE',
            },
          ],
        ]),
      ),
    };
    const query = new ZaloInboxQueryService(
      prisma,
      notifications,
      identities as never,
      members as never,
    );
    const row = conversation({
      id: 'group',
      threadType: 'GROUP',
      updatedAt: new Date(),
      lastSyncedAt: null,
    });
    conversationStore.findMany.mockResolvedValue([
      {
        ...row,
        avatarUrl: 'https://example.com/group.jpg',
        messages: [
          {
            id: 'row',
            zaloMessageId: 'msg',
            senderId: 'peer',
            senderName: 'Original',
            sentAt: new Date(),
            reactions: [],
            pins: [],
          },
        ],
      },
    ]);
    const result = await query.listConversations('owner');
    expect(result.conversations[0].messages[0]).toMatchObject({
      senderId: 'peer',
      senderName: 'Member',
      senderAvatarUrl: 'https://example.com/member.jpg',
      from: { id: 'peer', avatarUrl: 'https://example.com/member.jpg' },
    });
  });

  it('locates a stored message inside its owned conversation with bounded neighbours', async () => {
    const target = {
      id: 'row',
      zaloMessageId: 'provider',
      sentAt: new Date('2026-10-09T00:00:00Z'),
      senderId: 'peer',
      senderName: 'Peer',
      body: 'hello',
      reactions: [],
      pins: [{ pinnedAt: new Date('2026-10-09T01:00:00Z') }],
      quoteData: null,
      quotedMessage: null,
      undoneAt: null,
    };
    const scoped = {
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'conversation',
          accountId: 'account',
          threadId: 'peer',
          threadType: 'USER',
          account: {},
        }),
      },
      zaloMessage: {
        findFirst: jest.fn().mockResolvedValue(target),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const members = { resolveSenders: jest.fn().mockResolvedValue(new Map()) };
    const query = new ZaloInboxQueryService(
      scoped as never,
      notifications,
      identities as never,
      members as never,
    );
    const result = await query.getMessageContext(
      'owner',
      'conversation',
      'row',
      10,
    );
    expect(result).toMatchObject({
      targetMessageId: 'row',
      sourceAccountId: 'account',
      messages: [
        {
          messageId: 'row',
          pinned: true,
          pinnedAt: '2026-10-09T01:00:00.000Z',
        },
      ],
    });
    expect(scoped.zaloConversation.findFirst.mock.calls[0][0].where).toEqual({
      id: 'conversation',
      account: { userId: 'owner' },
    });
    expect(scoped.zaloMessage.findFirst.mock.calls[0][0].where).toEqual({
      id: 'row',
      conversationId: 'conversation',
      deletedAt: null,
      hiddenForSelfAt: null,
    });
    expect(scoped.zaloMessage.findMany.mock.calls[0][0].take).toBe(10);
    scoped.zaloMessage.findFirst.mockResolvedValue(null);
    await expect(
      query.getMessageContext('owner', 'conversation', 'other'),
    ).rejects.toMatchObject({ status: 404 });
  });
});

function conversation(options: {
  id: string;
  threadType: 'USER' | 'GROUP';
  updatedAt: Date;
  lastSyncedAt: Date | null;
}) {
  return {
    id: options.id,
    accountId: 'account-1',
    threadId: `${options.id}-thread`,
    threadType: options.threadType,
    displayName: options.id,
    avatarUrl: null,
    groupMemberCount: options.threadType === 'GROUP' ? 12 : null,
    groupMetadataSyncedAt:
      options.threadType === 'GROUP' ? options.updatedAt : null,
    lastMessage: null,
    lastMessageAt: null,
    lastMessageFromSelf: false,
    unreadCount: 0,
    pinnedAt: null,
    historySyncedAt: null,
    createdAt: options.updatedAt,
    updatedAt: options.updatedAt,
    account: {
      id: 'account-1',
      displayName: 'Nguyễn Trọng Anh',
      avatarUrl: null,
      status: 'CONNECTED',
      lastSyncedAt: options.lastSyncedAt,
    },
    messages: [],
    tags: [],
    seenBy: [],
    _count: { messages: 0 },
  };
}
