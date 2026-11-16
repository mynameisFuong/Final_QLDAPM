import { Logger } from '@nestjs/common';
import { ZaloFriendsService } from './zalo-friends.service';
import { ListZaloFriendsDto } from './dto/zalo-friends.dto';

// In-memory Prisma boundary: no PrismaService lifecycle or database connection.
type Row = Record<string, any>;
function harness() {
  const accounts: Row[] = [
    {
      id: 'a',
      userId: 'owner',
      externalUserId: 'nick-a',
      connectionId: 'session-a',
      status: 'CONNECTED',
      displayName: 'A',
    },
    {
      id: 'b',
      userId: 'owner',
      externalUserId: 'nick-b',
      connectionId: 'session-b',
      status: 'CONNECTED',
      displayName: 'B',
    },
    {
      id: 'c',
      userId: 'other-tenant',
      externalUserId: 'nick-c',
      connectionId: 'session-c',
      status: 'CONNECTED',
      displayName: 'C',
    },
  ];
  const friends: Row[] = [];
  const syncs: Row[] = [];
  const conversations: Row[] = [];
  // Tags are scoped per user, not per nick: tag-a/tag-a2/tag-b all belong to
  // 'owner' (nicks a and b), reusable across either; tag-c belongs to the
  // other tenant and must stay out of reach.
  const tags = [
    { id: 'tag-a', userId: 'owner', name: 'Lead', color: '#0068FF' },
    { id: 'tag-a2', userId: 'owner', name: 'VIP', color: '#0068FF' },
    { id: 'tag-b', userId: 'owner', name: 'Other nick', color: '#0068FF' },
    { id: 'tag-c', userId: 'other-tenant', name: 'Private', color: '#0068FF' },
  ];
  let friendTags: Row[] = [];
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === 'AND')
        return value.every((clause: Row) => matches(row, clause));
      if (key === 'OR')
        return value.some((clause: Row) => matches(row, clause));
      if (key === 'account')
        return matches(
          accounts.find((account) => account.id === row.accountId) ?? {},
          value,
        );
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        if ('in' in value) return value.in.includes(row[key]);
        if ('not' in value) return row[key] !== value.not;
        if ('gt' in value) return row[key] != null && row[key] > value.gt;
        if ('lte' in value) return row[key] != null && row[key] <= value.lte;
        if ('contains' in value)
          return (row[key] ?? '')
            .toLowerCase()
            .includes(value.contains.toLowerCase());
      }
      return row[key] === value;
    });
  const db = {
    $queryRaw: jest.fn(async () => [{ id: 'account-lock' }]),
    zaloPersonalConnection: {
      findMany: jest.fn(async ({ where }) =>
        accounts.filter((row) => matches(row, where)),
      ),
      findFirst: jest.fn(
        async ({ where }) =>
          accounts.find((row) => matches(row, where)) ?? null,
      ),
    },
    zaloFriendSync: {
      upsert: jest.fn(async ({ where, create }) => {
        let row = syncs.find((row) => row.accountId === where.accountId);
        if (!row) {
          row = {
            ...create,
            status: 'NEVER_SYNCED',
            runId: null,
            startedAt: null,
            finishedAt: null,
            lastSuccessAt: null,
            leaseUntil: null,
            errorCode: null,
            processed: 0,
            page: 0,
          };
          syncs.push(row!);
        }
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        const rows = syncs.filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      }),
      findMany: jest.fn(async ({ where }) =>
        syncs.filter((row) => matches(row, where)),
      ),
    },
    zaloFriend: {
      upsert: jest.fn(async ({ where, create, update }) => {
        let row = friends.find((row) =>
          matches(row, where.accountId_zaloUserId),
        );
        if (row) Object.assign(row, update);
        else {
          row = { id: `friend-${friends.length}`, ...create };
          friends.push(row!);
        }
        return row;
      }),
      findMany: jest.fn(
        async ({ where, skip = 0, take, select, include }: Row) => {
          const rows = friends
            .filter((row) => matches(row, where))
            .sort(
              (a, b) =>
                (a.name ?? '').localeCompare(b.name ?? '') ||
                a.id.localeCompare(b.id),
            );
          return rows.slice(skip, take ? skip + take : undefined).map((row) =>
            select || include
              ? {
                  ...row,
                  account: accounts.find(
                    (account) => account.id === row.accountId,
                  ),
                  tags: friendTags
                    .filter((link) => link.friendId === row.id)
                    .map((link) => ({
                      tag: tags.find((tag) => tag.id === link.tagId),
                    })),
                }
              : { ...row },
          );
        },
      ),
      findFirst: jest.fn(
        async ({ where }) => friends.find((row) => matches(row, where)) ?? null,
      ),
      count: jest.fn(
        async ({ where }) =>
          friends.filter((row) => matches(row, where)).length,
      ),
    },
    zaloTag: {
      count: jest.fn(
        async ({ where }) => tags.filter((row) => matches(row, where)).length,
      ),
    },
    zaloFriendTag: {
      deleteMany: jest.fn(async ({ where }) => {
        friendTags = friendTags.filter((row) => !matches(row, where));
      }),
      createMany: jest.fn(async ({ data }) => {
        friendTags.push(...data);
      }),
    },
    zaloConversation: {
      findFirst: jest.fn(
        async ({ where }) =>
          conversations.find((row) => matches(row, where)) ?? null,
      ),
      findMany: jest.fn(async ({ where }) =>
        conversations
          .filter((row) => matches(row, where))
          .map(({ id, accountId, threadId }) => ({ id, accountId, threadId })),
      ),
    },
    $transaction: jest.fn(async (operation: any): Promise<any> =>
      typeof operation === 'function' ? operation(db) : Promise.all(operation),
    ),
  };
  const connector = {
    listFriends: jest
      .fn<Promise<any[]>, [string, number, number]>()
      .mockResolvedValue([]),
  };
  const service = new ZaloFriendsService(db as never, connector as never);
  return {
    service,
    db,
    connector,
    accounts,
    friends,
    syncs,
    conversations,
  };
}

const friend = (id: string, name = 'An') => ({
  userId: id,
  displayName: name,
  zaloName: name,
  avatar: 'https://example.com/avatar',
  isFr: 1,
  phoneNumber: 'same-phone',
  cookie: 'must-not-store',
});
const query = (overrides = {}) =>
  Object.assign(new ListZaloFriendsDto(), overrides);

describe('Zalo friends manual sync (mock only)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('syncs all pages of two accounts sequentially, retains shared UID sources, and upserts on repeat', async () => {
    const h = harness();
    h.connector.listFriends.mockImplementation(
      async (connection, count, page) => {
        expect(count).toBe(200);
        if (page === 1)
          return [
            friend('shared'),
            ...Array.from({ length: 199 }, (_, index) =>
              friend(`${connection}-page-1-${index}`),
            ),
          ];
        if (page === 2) return [friend(`${connection}-only`)];
        return [];
      },
    );
    const accepted = await h.service.startSync('owner', 'ALL');
    expect(accepted.accountIds).toEqual(['a', 'b']);
    await jest.runAllTimersAsync();
    expect(
      h.connector.listFriends.mock.calls.map(([connection, , page]) => [
        connection,
        page,
      ]),
    ).toEqual([
      ['session-a', 1],
      ['session-a', 2],
      ['session-b', 1],
      ['session-b', 2],
    ]);
    expect(h.friends).toHaveLength(402);
    const shared = h.friends.find((row) => row.zaloUserId === 'shared')!;
    expect(
      (await h.service.detail('owner', shared.id)).sources.map(
        (source) => source.accountId,
      ),
    ).toEqual(['a', 'b']);
    expect(JSON.stringify(h.friends)).not.toContain('must-not-store');
    expect(
      (await h.service.syncStatus('owner')).accounts.every(
        (row) => row.status === 'SUCCESS' && row.processed === 201,
      ),
    ).toBe(true);
    await jest.advanceTimersByTimeAsync(60000);
    await h.service.startSync('owner');
    await jest.runAllTimersAsync();
    expect(h.friends).toHaveLength(402);
  });

  it('keeps previous rows when an account goes offline and still syncs the other account', async () => {
    const h = harness();
    h.friends.push({
      id: 'old',
      accountId: 'a',
      zaloUserId: 'old',
      name: 'Old',
      profile: {},
      syncedAt: new Date(0),
    });
    h.accounts[0].status = 'EXPIRED';
    h.connector.listFriends.mockImplementation(
      async (_connection, _count, page) => (page === 1 ? [friend('new')] : []),
    );
    await h.service.startSync('owner');
    await jest.runAllTimersAsync();
    expect(h.friends.find((row) => row.id === 'old')?.syncedAt).toEqual(
      new Date(0),
    );
    expect(
      h.connector.listFriends.mock.calls.every(([id]) => id === 'session-b'),
    ).toBe(true);
    expect(
      (await h.service.syncStatus('owner')).accounts.map((row) => [
        row.status,
        row.errorCode,
      ]),
    ).toEqual([
      ['ERROR', 'ACCOUNT_OFFLINE'],
      ['SUCCESS', null],
    ]);
  });

  it('reports partial sync after a page failure without removing old contacts or retrying quota errors', async () => {
    const h = harness();
    h.friends.push({
      id: 'old',
      accountId: 'a',
      zaloUserId: 'old',
      name: 'Old',
    });
    h.connector.listFriends
      .mockResolvedValueOnce(
        Array.from({ length: 200 }, (_, index) => friend(`new-${index}`)),
      )
      .mockRejectedValueOnce({ code: 12000, message: 'sensitive payload' });
    await h.service.startSync('owner', 'a');
    await jest.runAllTimersAsync();
    expect(h.friends).toHaveLength(201);
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({
      status: 'PARTIAL',
      processed: 200,
      page: 1,
      errorCode: 'PROVIDER_OR_STORAGE_ERROR',
    });
    expect(h.connector.listFriends).toHaveBeenCalledTimes(2);
  });

  it('finishes a non-empty short page without requesting it again', async () => {
    const h = harness();
    h.connector.listFriends.mockResolvedValue([friend('one'), friend('two')]);
    await h.service.startSync('owner', 'a');
    await jest.runAllTimersAsync();
    expect(h.connector.listFriends).toHaveBeenCalledTimes(1);
    expect(h.friends).toHaveLength(2);
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({ status: 'SUCCESS', processed: 2, page: 1 });
  });

  it('detects a provider repeating a full page instead of claiming complete success', async () => {
    const h = harness();
    const fullPage = Array.from({ length: 200 }, (_, index) =>
      friend(`same-${index}`),
    );
    h.connector.listFriends.mockResolvedValue(fullPage);
    await h.service.startSync('owner', 'a');
    await jest.runAllTimersAsync();
    expect(h.friends).toHaveLength(200);
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({ status: 'PARTIAL', errorCode: 'PAGINATION_STALLED' });
  });

  it('bounds retries to three completed transport attempts', async () => {
    const h = harness();
    h.connector.listFriends.mockRejectedValue({ code: 'ECONNRESET' });
    await h.service.startSync('owner', 'a');
    await jest.runAllTimersAsync();
    expect(h.connector.listFriends).toHaveBeenCalledTimes(3);
    expect((await h.service.syncStatus('owner', 'a')).accounts[0].status).toBe(
      'ERROR',
    );
  });

  it('times out without launching overlapping requests or committing late results', async () => {
    const h = harness();
    let complete!: (value: any[]) => void;
    h.connector.listFriends.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await h.service.startSync('owner', 'a');
    await jest.advanceTimersByTimeAsync(15001);
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({ status: 'ERROR', errorCode: 'REQUEST_TIMEOUT' });
    await expect(h.service.startSync('owner', 'b')).rejects.toThrow(
      'already in progress',
    );
    complete([friend('late')]);
    await jest.runAllTimersAsync();
    expect(h.friends).toHaveLength(0);
    expect(h.connector.listFriends).toHaveBeenCalledTimes(1);
  });

  it('rejects overlap and preserves a shared database lease across service instances', async () => {
    const h = harness();
    h.connector.listFriends.mockResolvedValueOnce([friend('one')]);
    await h.service.startSync('owner', 'a');
    await expect(h.service.startSync('owner', 'a')).rejects.toThrow(
      'already in progress',
    );
    const second = new ZaloFriendsService(h.db as never, h.connector as never);
    await expect(second.startSync('owner', 'a')).rejects.toThrow(
      'active or in its 60-second cooldown',
    );
    await jest.runAllTimersAsync();
    await expect(h.service.startSync('owner', 'a')).rejects.toThrow(
      '60-second cooldown',
    );
  });

  it('filters/searches/paginates relationships with accurate total and never leaks another tenant in sources', async () => {
    const h = harness();
    h.friends.push(
      { id: '1', accountId: 'a', zaloUserId: 'shared', name: 'An One' },
      { id: '2', accountId: 'b', zaloUserId: 'shared', name: 'An Two' },
      { id: '3', accountId: 'a', zaloUserId: 'different', name: 'Binh' },
      { id: '4', accountId: 'c', zaloUserId: 'shared', name: 'An Private' },
    );
    const page = await h.service.list(
      'owner',
      query({ search: 'an', page: 2, limit: 1, accountId: 'ALL' }),
    );
    expect(page.total).toBe(2);
    expect(page.items.map((row) => row.id)).toEqual(['2']);
    expect(page.items[0].sources.map((source) => source.accountId)).toEqual([
      'a',
      'b',
    ]);
    const filtered = await h.service.list('owner', query({ accountId: 'a' }));
    expect(filtered.total).toBe(2);
    expect(filtered.items.every((row) => row.accountId === 'a')).toBe(true);
    await expect(h.service.detail('owner', '4')).rejects.toThrow('not found');
    await expect(
      h.service.list('owner', query({ accountId: 'c' })),
    ).rejects.toThrow('not found');
    await expect(h.service.startSync('owner', 'c')).rejects.toThrow(
      'not found',
    );
    await expect(h.service.syncStatus('owner', 'c')).rejects.toThrow(
      'not found',
    );
    expect(h.connector.listFriends).not.toHaveBeenCalled();
  });

  it('maps only the exact source-account one-to-one conversation', async () => {
    const h = harness();
    h.friends.push(
      { id: '1', accountId: 'a', zaloUserId: 'shared', name: 'An' },
      { id: '2', accountId: 'b', zaloUserId: 'shared', name: 'An B' },
    );
    h.conversations.push(
      {
        id: 'conversation-a',
        accountId: 'a',
        threadId: 'shared',
        threadType: 'USER',
      },
      {
        id: 'conversation-private',
        accountId: 'c',
        threadId: 'shared',
        threadType: 'USER',
      },
    );

    const page = await h.service.list('owner', query());
    expect(
      page.items.map(({ id, conversationId }) => [id, conversationId]),
    ).toEqual([
      ['1', 'conversation-a'],
      ['2', null],
    ]);
  });

  it("supports multiple CRM tags shared across the user's nicks and rejects tags from other tenants", async () => {
    const h = harness();
    h.friends.push({
      id: '1',
      accountId: 'a',
      zaloUserId: 'shared',
      name: 'An',
    });
    const result = await h.service.setTags('owner', '1', {
      tags: ['tag-a', 'tag-a2'],
    });
    expect(result.sources[0].tags).toHaveLength(2);
    expect(result.conversationId).toBeNull();
    const replaced = await h.service.setTags('owner', '1', {
      tags: ['tag-a2'],
    });
    expect(replaced.sources[0].tags.map((tag) => tag.id)).toEqual(['tag-a2']);
    // tag-b lives on nick b, not this friend's nick a — still fine, since
    // tags are the caller's own, not scoped to one specific nick.
    const fromOtherNick = await h.service.setTags('owner', '1', {
      tags: ['tag-b'],
    });
    expect(fromOtherNick.sources[0].tags.map((tag) => tag.id)).toEqual([
      'tag-b',
    ]);
    const cleared = await h.service.setTags('owner', '1', { tags: [] });
    expect(cleared.sources[0].tags).toEqual([]);
    h.db.zaloFriendTag.deleteMany.mockClear();
    await expect(
      h.service.setTags('owner', '1', { tags: ['tag-c'] }),
    ).rejects.toThrow('belong to the caller');
    expect(h.db.zaloFriendTag.deleteMany).not.toHaveBeenCalled();
    await expect(
      h.service.setTags('other-tenant', '1', { tags: [] }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('distinguishes never synced, empty success, and interrupted runs after restart', async () => {
    const h = harness();
    expect((await h.service.syncStatus('owner', 'a')).accounts[0].status).toBe(
      'NEVER_SYNCED',
    );
    await h.service.startSync('owner', 'a');
    await jest.runAllTimersAsync();
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({ status: 'SUCCESS', processed: 0 });
    Object.assign(h.syncs[0], {
      status: 'RUNNING',
      processed: 2,
      leaseUntil: new Date(0),
    });
    expect(
      (await h.service.syncStatus('owner', 'a')).accounts[0],
    ).toMatchObject({ status: 'PARTIAL', errorCode: 'SYNC_INTERRUPTED' });
  });

  it('contains database errors in the detached job, logs no exception payload and proceeds to other accounts', async () => {
    const h = harness();
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const update = h.db.zaloFriendSync.updateMany.getMockImplementation()!;
    h.db.zaloFriendSync.updateMany.mockImplementation(async (args) => {
      if (args.where.accountId === 'a' && args.data.status === 'RUNNING')
        throw new Error('cookie=SECRET');
      return update(args);
    });
    await h.service.startSync('owner');
    await jest.runAllTimersAsync();
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
    expect(h.connector.listFriends).toHaveBeenCalledWith('session-b', 200, 1);
  });
});
