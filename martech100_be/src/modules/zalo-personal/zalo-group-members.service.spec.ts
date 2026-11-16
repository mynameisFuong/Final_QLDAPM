import { ZaloGroupMembersService } from './zalo-group-members.service';

function harness() {
  const conversation = {
    accountId: 'a',
    threadId: 'group',
    threadType: 'GROUP',
    account: { status: 'CONNECTED', connectionId: 'session' },
  };
  const prisma = {
    zaloConversation: { findFirst: jest.fn().mockResolvedValue(conversation) },
    zaloFriend: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const connector = {
    fetchConversationProfile: jest.fn().mockResolvedValue({
      threadType: 'GROUP',
      group: {
        groupId: 'group',
        totalMembers: 3,
        members: [
          {
            userId: 'peer',
            displayName: 'Public name',
            avatarUrl: 'https://example.com/member.jpg',
          },
        ],
      },
    }),
  };
  const service = new ZaloGroupMembersService(
    prisma as never,
    connector as never,
  );
  const context = (accountId = 'a', threadId = 'group') => [
    {
      accountId,
      threadId,
      threadType: 'GROUP',
      messages: [{ senderId: 'peer' }],
    },
  ];
  return { service, prisma, connector, conversation, context };
}

describe('group sender avatars (mock only)', () => {
  it.each([
    ['owner', 'OWNER', true],
    ['admin', 'ADMIN', true],
    ['peer', 'MEMBER', false],
  ])(
    'returns verified %s permissions and member roles',
    async (self, role, canManage) => {
      const h = harness();
      h.prisma.zaloConversation.findFirst.mockResolvedValue({
        ...h.conversation,
        account: { ...h.conversation.account, externalUserId: self },
      });
      h.service.remember(
        'user',
        'a',
        'group',
        [
          { userId: 'owner', displayName: null, avatarUrl: null },
          { userId: 'admin', displayName: null, avatarUrl: null },
          { userId: 'peer', displayName: null, avatarUrl: null },
        ],
        3,
        {
          name: 'Name',
          avatarUrl: null,
          creatorId: 'owner',
          adminIds: ['admin'],
        },
      );
      const result = await h.service.listMembers('user', 'conversation');
      expect(result.permissions).toMatchObject({
        role,
        canManage,
        verified: true,
      });
      expect(result.members.map((member) => member.role)).toEqual([
        'OWNER',
        'ADMIN',
        'MEMBER',
      ]);
      expect(result.completeness).toBe('COMPLETE');
      h.prisma.zaloConversation.findFirst.mockResolvedValue({
        ...h.conversation,
        account: {
          ...h.conversation.account,
          status: 'DISCONNECTED',
          externalUserId: self,
        },
      });
      const offline = await h.service.listMembers('user', 'conversation');
      expect(offline.status).toBe('OFFLINE_CACHE');
      expect(offline.permissions.verified).toBe(false);
      expect(h.connector.fetchConversationProfile).not.toHaveBeenCalled();
    },
  );

  it('never marks unknown group permissions verified', async () => {
    const h = harness();
    const result = await h.service.listMembers('user', 'conversation');
    expect(result.permissions).toMatchObject({
      role: 'UNKNOWN',
      verified: false,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('uses a stored friend avatar and scopes the lookup by owner and source account', async () => {
    const h = harness();
    h.prisma.zaloFriend.findMany.mockResolvedValue([
      {
        accountId: 'a',
        zaloUserId: 'peer',
        name: 'Stored name',
        avatar: 'https://example.com/friend.jpg',
      },
    ]);
    const result = await h.service.resolveSenders('owner', h.context());
    expect(result.get('a:GROUP:group:peer')).toMatchObject({
      source: 'FRIEND_CACHE',
      avatarUrl: 'https://example.com/friend.jpg',
    });
    expect(h.prisma.zaloFriend.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          account: { userId: 'owner' },
          accountId: { in: ['a'] },
          zaloUserId: { in: ['peer'] },
        }),
      }),
    );
    expect(h.connector.fetchConversationProfile).not.toHaveBeenCalled();
  });

  it('returns an allowed non-friend avatar from group metadata with partial completeness', async () => {
    const h = harness();
    const result = await h.service.listMembers('owner', 'conversation');
    expect(result.members[0]).toMatchObject({
      userId: 'peer',
      source: 'GROUP_CACHE',
      avatarUrl: 'https://example.com/member.jpg',
    });
    expect(result.completeness).toBe('PARTIAL');
    const senders = await h.service.resolveSenders('owner', h.context());
    expect(senders.get('a:GROUP:group:peer')?.avatarUrl).toBe(
      'https://example.com/member.jpg',
    );
    await h.service.listMembers('owner', 'conversation');
    expect(h.connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
  });

  it('never leaks a cached member across owner, account or group', async () => {
    const h = harness();
    h.service.remember(
      'owner',
      'a',
      'group',
      [
        {
          userId: 'peer',
          displayName: 'Name',
          avatarUrl: 'https://example.com/a.jpg',
        },
      ],
      1,
    );
    expect((await h.service.resolveSenders('other', h.context())).size).toBe(0);
    expect((await h.service.resolveSenders('owner', h.context('b'))).size).toBe(
      0,
    );
    expect(
      (await h.service.resolveSenders('owner', h.context('a', 'other-group')))
        .size,
    ).toBe(0);
    h.prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      h.service.listMembers('other', 'conversation'),
    ).rejects.toMatchObject({ status: 404 });
    expect(h.connector.fetchConversationProfile).not.toHaveBeenCalled();
  });

  it('keeps departed sender avatars for historical messages and reads cache offline', async () => {
    const h = harness();
    await h.service.listMembers('owner', 'conversation');
    h.service.remember('owner', 'a', 'group', [], 0);
    h.conversation.account.status = 'DISCONNECTED';
    const list = await h.service.listMembers('owner', 'conversation');
    expect(list.status).toBe('OFFLINE_CACHE');
    expect(list.members).toEqual([]);
    expect(
      (await h.service.resolveSenders('owner', h.context())).get(
        'a:GROUP:group:peer',
      )?.avatarUrl,
    ).toBe('https://example.com/member.jpg');
    expect(h.connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
  });

  it('handles missing/invalid/expired avatars and unknown senders without provider calls', async () => {
    const h = harness();
    h.service.remember(
      'owner',
      'a',
      'group',
      [
        {
          userId: 'peer',
          displayName: 'Name',
          avatarUrl: 'https://example.com/a.jpg?expires=1',
        },
      ],
      1,
    );
    expect(
      (await h.service.resolveSenders('owner', h.context())).get(
        'a:GROUP:group:peer',
      )?.avatarUrl,
    ).toBeNull();
    expect(
      (
        await h.service.resolveSenders('owner', [
          { ...h.context()[0], messages: [{ senderId: 'new-person' }] },
        ])
      ).size,
    ).toBe(0);
    expect(h.connector.fetchConversationProfile).not.toHaveBeenCalled();
  });

  it('deduplicates group requests and blocks concurrent requests for another group', async () => {
    const h = harness();
    let complete!: (value: unknown) => void;
    h.connector.fetchConversationProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const first = h.service.listMembers('owner', 'conversation');
    const second = h.service.listMembers('owner', 'conversation');
    await Promise.resolve();
    await Promise.resolve();
    h.prisma.zaloConversation.findFirst.mockResolvedValue({
      ...h.conversation,
      threadId: 'another',
    });
    expect((await h.service.listMembers('owner', 'another')).status).toBe(
      'UNAVAILABLE',
    );
    complete({
      threadType: 'GROUP',
      group: { groupId: 'group', totalMembers: 0, members: [] },
    });
    await Promise.all([first, second]);
    expect(h.connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
  });

  it('backs off after 429 and preserves the prior profile without raw errors', async () => {
    const h = harness();
    await h.service.listMembers('owner', 'conversation');
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 7 * 60 * 60_000);
    h.connector.fetchConversationProfile.mockRejectedValue({
      status: 429,
      token: 'private',
    });
    const result = await h.service.listMembers('owner', 'conversation');
    expect(result.status).toBe('STALE_CACHE');
    expect(result.members[0].avatarUrl).toBe('https://example.com/member.jpg');
    expect(result.errorCode).toBe('GROUP_METADATA_UNAVAILABLE');
    expect(JSON.stringify(result)).not.toContain('private');
    await h.service.listMembers('owner', 'conversation');
    expect(h.connector.fetchConversationProfile).toHaveBeenCalledTimes(2);
  });

  it('rejects a direct conversation as a group and wrong-group provider responses', async () => {
    const h = harness();
    h.conversation.threadType = 'USER';
    await expect(
      h.service.listMembers('owner', 'conversation'),
    ).rejects.toMatchObject({ status: 400 });
    h.conversation.threadType = 'GROUP';
    h.connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { groupId: 'wrong', members: [], totalMembers: 0 },
    });
    expect(
      (await h.service.listMembers('owner', 'conversation')).members,
    ).toEqual([]);
  });

  it('uses the source account avatar for a self message with the provider zero UID', async () => {
    const h = harness();
    const result = await h.service.resolveSenders('owner', [
      {
        ...h.context()[0],
        account: {
          externalUserId: 'own-uid',
          displayName: 'Own name',
          avatarUrl: 'https://example.com/own.jpg',
        },
        messages: [{ senderId: '0', isFromSelf: true }],
      },
    ]);
    expect(result.get('a:GROUP:group:0')).toMatchObject({
      userId: 'own-uid',
      source: 'ACCOUNT_CACHE',
      avatarUrl: 'https://example.com/own.jpg',
    });
  });

  it('times out while retaining the concurrency gate and discards a late result', async () => {
    jest.useFakeTimers();
    const h = harness();
    let complete!: (value: unknown) => void;
    h.connector.fetchConversationProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const request = h.service.listMembers('owner', 'conversation');
    await jest.advanceTimersByTimeAsync(8001);
    expect((await request).status).toBe('UNAVAILABLE');
    await h.service.listMembers('owner', 'conversation');
    expect(h.connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
    complete({
      threadType: 'GROUP',
      group: {
        groupId: 'group',
        members: [{ userId: 'late', displayName: 'Late', avatarUrl: null }],
        totalMembers: 1,
      },
    });
    await jest.runAllTimersAsync();
    expect(
      (
        await h.service.resolveSenders('owner', [
          { ...h.context()[0], messages: [{ senderId: 'late' }] },
        ])
      ).size,
    ).toBe(0);
  });
});
