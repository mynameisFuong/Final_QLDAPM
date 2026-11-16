import {
  ZaloCustomerIdentityResolver,
  safeZaloImage,
} from './zalo-customer-identity.resolver';
import { ZaloInboxConversationService } from '../zalo-inbox/zalo-inbox-conversation.service';

function harness() {
  const tag = { id: 'vip', userId: 'owner', name: 'VIP', color: '#0068FF' };
  const friends: any[] = [
    {
      id: 'fa',
      accountId: 'a',
      zaloUserId: '12345',
      name: 'Friend A',
      avatar: 'https://example.com/friend.jpg',
      syncedAt: new Date(),
      profile: {
        cover: 'https://example.com/cover.jpg',
        isFriend: true,
        dateOfBirth: 946684800,
        dateOfBirthText: '01/01',
      },
      tags: [{ tag }],
      account: { userId: 'owner', status: 'CONNECTED' },
    },
  ];
  const conversations: any[] = [
    {
      id: 'ca',
      accountId: 'a',
      threadId: '12345',
      threadType: 'USER',
      displayName: 'Conversation A',
      avatarUrl: null,
      groupMemberCount: null,
      groupMetadataSyncedAt: null,
      updatedAt: new Date(),
      tags: [],
      account: { userId: 'owner', status: 'CONNECTED' },
    },
  ];
  const matches = (row: any, where: any): boolean =>
    Object.entries(where).every(([key, val]: [string, any]) =>
      key === 'account'
        ? matches(row.account, val)
        : val && typeof val === 'object' && 'in' in val
          ? val.in.includes(row[key])
          : row[key] === val,
    );
  const table = (rows: any[]) => ({
    findFirst: jest.fn(
      async ({ where }) => rows.find((r) => matches(r, where)) ?? null,
    ),
    findMany: jest.fn(async ({ where }) =>
      rows.filter((r) => matches(r, where)),
    ),
  });
  const linkTable = (rows: any[], field: string) => ({
    deleteMany: jest.fn(async ({ where }) => {
      rows.find((r) => r.id === where[field]).tags = [];
    }),
    createMany: jest.fn(async ({ data }) => {
      for (const link of data)
        rows
          .find((r) => r.id === link[field])
          .tags.push({ tag: { ...tag, id: link.tagId } });
    }),
  });
  const db: any = {
    zaloFriend: table(friends),
    zaloConversation: table(conversations),
    zaloTag: {
      count: jest.fn(async ({ where }) =>
        where.userId === 'owner' &&
        where.id.in.every((id: string) => id === 'vip')
          ? where.id.in.length
          : 0,
      ),
    },
    zaloFriendTag: linkTable(friends, 'friendId'),
    zaloConversationTag: linkTable(conversations, 'conversationId'),
    $queryRaw: jest.fn(async () => [{ id: 'a' }]),
    $transaction: jest.fn(async (fn: (tx: any) => unknown) => fn(db)),
  };
  const resolver = new ZaloCustomerIdentityResolver(db);
  return { db, resolver, friends, conversations };
}

describe('Zalo customer identity (database only)', () => {
  it('returns the same profile/avatar/tags from friend and conversation identities', async () => {
    const h = harness();
    const contact = await h.resolver.byContact('owner', 'a', '12345');
    const conversation = await h.resolver.byConversation('owner', 'ca');
    expect(conversation).toEqual(contact);
    expect(conversation.profile.displayName).toBe('Friend A');
    expect(conversation.avatar).toBe('https://example.com/friend.jpg');
    expect(conversation.profile.dateOfBirthText).toBe('01/01');
    expect(conversation.tags.map((tag) => tag.id)).toEqual(['vip']);
  });

  it('preserves two source relationships for the same UID and excludes other owners', async () => {
    const h = harness();
    h.friends.push({
      ...h.friends[0],
      id: 'fb',
      accountId: 'b',
      name: 'Friend B',
      tags: [],
    });
    h.friends.push({
      ...h.friends[0],
      id: 'private',
      accountId: 'private',
      account: { userId: 'other', status: 'CONNECTED' },
    });
    const result = await h.resolver.batch('owner', [
      { accountId: 'a', userId: '12345' },
      { accountId: 'b', userId: '12345' },
      { accountId: 'private', userId: '12345' },
    ]);
    expect(result.size).toBe(2);
    expect(result.get('a:12345')?.conversationId).toBe('ca');
    expect(result.get('b:12345')?.conversationId).toBeNull();
    expect(result.get('b:12345')?.profile.displayName).toBe('Friend B');
    expect(result.get('b:12345')?.tags).toEqual([]);
    await expect(
      h.resolver.byConversation('other', 'ca'),
    ).rejects.toMatchObject({ status: 404 });
    expect(await h.resolver.byContact('other', 'a', '12345')).toBeNull();
  });

  it('keeps a basic conversation-only profile readable offline without a Zalo request', async () => {
    const h = harness();
    h.friends.length = 0;
    h.conversations[0].account.status = 'DISCONNECTED';
    const connector = {
      fetchConversationProfile: jest.fn().mockRejectedValue({ status: 429 }),
    };
    const service = new ZaloInboxConversationService(
      h.db,
      connector as never,
      h.resolver,
    );
    const result = await service.getProfile('owner', 'ca');
    expect(result.profile.displayName).toBe('Conversation A');
    expect(result.dataStatus).toBe('CONVERSATION_CACHE');
    expect(result.profile.phone).toBeNull();
    expect(connector.fetchConversationProfile).not.toHaveBeenCalled();
  });

  it('keeps groups separate even when their ID equals a friend UID', async () => {
    const h = harness();
    h.conversations[0].threadType = 'GROUP';
    h.conversations[0].groupMemberCount = 18;
    h.conversations[0].groupMetadataSyncedAt = new Date(
      '2026-10-09T00:00:00.000Z',
    );
    const result = await h.resolver.byConversation('owner', 'ca');
    expect(result.friendId).toBeNull();
    expect(result.zaloUserId).toBeNull();
    expect(result.profile.displayName).toBe('Conversation A');
    expect(result.tags).toEqual([]);
    expect(result.profile.isFriend).toBeNull();
    expect(result.profile.threadType).toBe('GROUP');
    expect(result.profile.group).toMatchObject({
      groupId: '12345',
      totalMembers: 18,
      metadataSyncedAt: '2026-10-09T00:00:00.000Z',
    });
  });

  it('falls back to a valid conversation avatar, then stable initials, for invalid/expired URLs', async () => {
    const h = harness();
    h.friends[0].avatar = 'https://example.com/a.jpg?expires=1';
    h.conversations[0].avatarUrl = 'https://example.com/conversation.jpg';
    expect((await h.resolver.byConversation('owner', 'ca')).avatar).toBe(
      h.conversations[0].avatarUrl,
    );
    h.conversations[0].avatarUrl = 'javascript:alert(1)';
    const first = await h.resolver.byConversation('owner', 'ca');
    expect(first.avatar).toBeNull();
    expect(first.avatarFallbackUrl).toMatch(/^data:image\/svg\+xml,/);
    expect(
      (await h.resolver.byConversation('owner', 'ca')).avatarFallbackUrl,
    ).toBe(first.avatarFallbackUrl);
    expect(
      safeZaloImage('https://secret:password@example.com/avatar'),
    ).toBeNull();
    expect(
      safeZaloImage('https://example.com/avatar?expires=1000'),
    ).toBeNull();
    expect(
      safeZaloImage('https://example.com/avatar?expires=1000000000000'),
    ).toBeNull();
  });

  it('mirrors replace/removal in both directions using a source-account row lock', async () => {
    const h = harness();
    await h.resolver.replaceTags('owner', { friendId: 'fa' }, ['vip']);
    expect(h.conversations[0].tags).toEqual(h.friends[0].tags);
    await h.resolver.replaceTags('owner', { conversationId: 'ca' }, []);
    expect(h.conversations[0].tags).toEqual([]);
    expect(h.friends[0].tags).toEqual([]);
    expect(h.db.$queryRaw).toHaveBeenCalledTimes(2);
    expect(h.db.$queryRaw.mock.calls[0][0].strings.join('')).toContain(
      'FOR UPDATE',
    );
    expect((await h.resolver.byContact('owner', 'a', '12345'))?.tags).toEqual(
      [],
    );
  });

  it('keeps group tags separate from a personal friend with the same ID', async () => {
    const h = harness();
    h.conversations[0].threadType = 'GROUP';
    await h.resolver.replaceTags('owner', { conversationId: 'ca' }, []);
    expect(h.friends[0].tags).toHaveLength(1);
    expect(h.db.zaloFriendTag.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects invalid/duplicate/cross-account tags before deleting existing links', async () => {
    const h = harness();
    await expect(
      h.resolver.replaceTags('owner', { friendId: 'fa' }, ['vip', 'vip']),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      h.resolver.replaceTags('owner', { friendId: 'fa' }, [
        'other-account-tag',
      ]),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      h.resolver.replaceTags('other', { friendId: 'fa' }, []),
    ).rejects.toMatchObject({ status: 404 });
    expect(h.db.zaloFriendTag.deleteMany).not.toHaveBeenCalled();
    expect(h.db.zaloConversationTag.deleteMany).not.toHaveBeenCalled();
  });
});
