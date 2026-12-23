import { Prisma } from '@prisma/client';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import { InboxSyncService } from '../inbox/inbox-sync.service';
import { FacebookOAuthService } from './facebook-oauth.service';
import { FacebookTokenService } from './facebook-token.service';

describe('FacebookOAuthService', () => {
  const oauthScopes = [
    'public_profile',
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts',
    'pages_messaging',
    'pages_manage_metadata',
  ];
  const values = {
    'facebook.oauthStateTtlSeconds': 600,
    'facebook.pagesSyncLimit': 500,
    'facebook.graphApiVersion': 'v26.0',
    'facebook.appId': 'app-id',
    'facebook.appSecret': 'app-secret',
    'facebook.redirectUri': 'https://api.example.com/facebook/oauth/callback',
    'facebook.resultRedirectUri': 'https://app.example.com/settings/facebook',
  };
  const config = {
    getOrThrow: jest.fn((key: keyof typeof values) => values[key]),
    get: jest.fn(() => oauthScopes),
  };
  const stateStore = {
    deleteMany: jest.fn(),
    create: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  };
  const prisma = {
    facebookConnection: { findMany: jest.fn() },
    facebookOAuthState: stateStore,
    user: { findUnique: jest.fn() },
    organizationMember: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(),
  };
  const graph = {
    exchangeCodeForToken: jest.fn(),
    exchangeForLongLivedToken: jest.fn(),
    getProfile: jest.fn(),
    getManagedPages: jest.fn(),
  };
  const tokens = {
    getFacebookUserToken: jest.fn(),
    encrypt: jest.fn((token: string) => `encrypted:${token}`),
  };
  const inboxSync = { syncPages: jest.fn().mockResolvedValue(undefined) };
  let service: FacebookOAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    inboxSync.syncPages.mockResolvedValue(undefined);
    prisma.user.findUnique.mockResolvedValue({ id: 'user-a' });
    stateStore.updateMany.mockResolvedValue({ count: 1 });
    service = new FacebookOAuthService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      graph as unknown as FbGraphService,
      tokens as unknown as FacebookTokenService,
      inboxSync as unknown as InboxSyncService,
    );
  });

  it('disconnects only the caller and retains a shared Page with its other grant', async () => {
    const tx = {
      facebookConnection: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'own', facebookUserId: 'fb-a',
          pageConnections: ['shared', 'private'].map((facebookPageId) => ({ page: { facebookPageId } })),
        }]),
        updateMany: jest.fn(),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([
          { page: { facebookPageId: 'shared' }, pageTokenEncrypted: 'other-grant' },
        ]),
      },
      facebookToken: { deleteMany: jest.fn() },
      facebookPageConnection: { deleteMany: jest.fn() },
      facebookPage: { updateMany: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce((work) => work(tx));
    await expect(service.disconnect('user-a')).resolves.toEqual({ disconnected: true });
    expect(tx.facebookConnection.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-a', status: 'ACTIVE' },
    }));
    expect(tx.facebookToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-a', fbUserId: { in: ['fb-a'] } },
    });
    expect(tx.facebookPageAccessConnection.updateMany).toHaveBeenCalledWith({
      where: { connectionId: { in: ['own'] } },
      data: { status: 'REVOKED', pageTokenEncrypted: null },
    });
    expect(tx.facebookPage.updateMany).toHaveBeenCalledWith({
      where: { pageId: 'shared' }, data: { pageAccessToken: 'other-grant' },
    });
    expect(tx.facebookPage.updateMany).toHaveBeenCalledWith({
      where: { pageId: { in: ['private'] }, connections: { none: {} } },
      data: { pageAccessToken: null, linkStatus: 'NOT_LINKED' },
    });
    tx.facebookConnection.findMany.mockResolvedValue([]);
    prisma.$transaction.mockImplementationOnce((work) => work(tx));
    await expect(service.disconnect('user-a')).resolves.toEqual({ disconnected: false });
    expect(tx.facebookConnection.updateMany).toHaveBeenCalledTimes(1);
  });

  it('discovers only new authorized pages and preserves existing member permissions', async () => {
    prisma.facebookConnection.findMany.mockResolvedValueOnce([
      { id: 'own', updatedAt: new Date() },
    ]);
    tokens.getFacebookUserToken.mockResolvedValueOnce('token');
    graph.getManagedPages.mockResolvedValueOnce({
      data: [
        { id: 'known', access_token: 'old' },
        { id: 'unavailable' },
        { id: 'new', name: 'New', access_token: 'new-token' },
      ],
    });
    const tx = {
      facebookConnection: {
        findFirst: jest.fn().mockResolvedValue({
          pageConnections: [{ page: { facebookPageId: 'known' } }],
        }),
      },
      organizationMember: {
        findFirst: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
      },
      facebookPage: { upsert: jest.fn().mockResolvedValue({ id: 'page' }) },
      facebookPageResource: {
        upsert: jest.fn().mockResolvedValue({ id: 'resource' }),
      },
      facebookPageConnection: { upsert: jest.fn() },
      facebookPageAccessConnection: { upsert: jest.fn() },
      userPagePermission: { upsert: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce((work) => work(tx));
    expect(await service.discoverPages('user-a')).toEqual({ added: 1 });
    expect(tokens.getFacebookUserToken).toHaveBeenCalledWith('user-a', 'own');
    expect(tx.facebookPage.upsert).toHaveBeenCalledTimes(1);
    expect(tx.facebookPage.upsert.mock.calls[0][0].where.pageId).toBe('new');
    expect(tx.facebookPage.upsert.mock.calls[0][0].update).not.toHaveProperty(
      'isActive',
    );
    expect(tx.userPagePermission.upsert).not.toHaveBeenCalled();
  });

  it('creates a random state, stores only its hash, and builds the OAuth URL', async () => {
    prisma.$transaction.mockResolvedValueOnce([]);
    const first = new URL(await service.createAuthorizationUrl('user-a'));
    const second = new URL(await service.createAuthorizationUrl('user-a'));
    expect(first.searchParams.get('state')).toBeTruthy();
    expect(first.searchParams.get('state')).not.toBe(
      second.searchParams.get('state'),
    );
    const createCall = stateStore.create.mock.calls[0][0];
    expect(createCall.data.state).toMatch(/^[a-f0-9]{64}$/);
    expect(createCall.data.state).not.toBe(first.searchParams.get('state'));
    expect(first.searchParams.get('scope')?.split(',')).toEqual(oauthScopes);
  });

  it('does not create OAuth state for a missing legacy user', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);

    await expect(
      service.createAuthorizationUrl('missing-user'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired state before calling Meta', async () => {
    stateStore.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.handleCallback('code', 'bad-state'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(graph.exchangeCodeForToken).not.toHaveBeenCalled();
  });

  it('rejects an expired state', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() - 1_000),
    });
    await expect(
      service.handleCallback('code', 'expired-state'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(stateStore.deleteMany).not.toHaveBeenCalled();
  });

  it('denies a concurrent replay when the atomic consume loses the race', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    stateStore.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.handleCallback('code', 'replayed-state'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(graph.exchangeCodeForToken).not.toHaveBeenCalled();
  });

  it('does not persist a connection when Meta token exchange fails', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    stateStore.deleteMany.mockResolvedValueOnce({ count: 1 });
    graph.exchangeCodeForToken.mockRejectedValueOnce(
      new Error('safe test failure'),
    );
    await expect(
      service.handleCallback('invalid-code', 'valid-state'),
    ).rejects.toThrow('safe test failure');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('syncs account and Pages with upserts so reconnect does not duplicate', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    stateStore.deleteMany.mockResolvedValueOnce({ count: 1 });
    graph.exchangeCodeForToken.mockResolvedValueOnce({
      access_token: 'short',
      token_type: 'bearer',
    });
    graph.exchangeForLongLivedToken.mockResolvedValueOnce({
      access_token: 'long',
      token_type: 'bearer',
      expires_in: 3600,
    });
    graph.getProfile.mockResolvedValueOnce({
      id: 'fb-user',
      name: 'FB User',
    });
    graph.getManagedPages.mockResolvedValueOnce({
      data: [{ id: 'fb-page', name: 'Page', access_token: 'page-token' }],
    });
    const tx = {
      facebookToken: { upsert: jest.fn() },
      facebookPage: { upsert: jest.fn().mockResolvedValue({ id: 'page-id' }) },
      facebookPageConnection: { upsert: jest.fn() },
      facebookConnection: {
        upsert: jest.fn().mockResolvedValue({ id: 'connection-id' }),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        upsert: jest.fn(),
      },
      facebookPageResource: {
        upsert: jest.fn().mockResolvedValue({ id: 'page-id' }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
    );

    await service.handleCallback('code', 'valid-state');

    expect(tx.facebookConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_facebookUserId: {
            userId: 'user-a',
            facebookUserId: 'fb-user',
          },
        },
      }),
    );
    expect(tx.facebookPageResource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { facebookPageId: 'fb-page' } }),
    );
    expect(tx.facebookPageAccessConnection.upsert).toHaveBeenCalledTimes(1);
  });

  it('grants itself full page permissions outright when the connecting user is their organization admin', async () => {
    prisma.organizationMember.findFirst.mockResolvedValueOnce({
      role: 'ADMIN',
    });
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    stateStore.deleteMany.mockResolvedValueOnce({ count: 1 });
    graph.exchangeCodeForToken.mockResolvedValueOnce({
      access_token: 'short',
      token_type: 'bearer',
    });
    graph.exchangeForLongLivedToken.mockResolvedValueOnce({
      access_token: 'long',
      token_type: 'bearer',
      expires_in: 3600,
    });
    graph.getProfile.mockResolvedValueOnce({ id: 'fb-user', name: 'FB User' });
    graph.getManagedPages.mockResolvedValueOnce({
      data: [{ id: 'fb-page', name: 'Page', access_token: 'page-token' }],
    });
    const tx = {
      facebookToken: { upsert: jest.fn() },
      facebookPage: { upsert: jest.fn().mockResolvedValue({ id: 'page-id' }) },
      facebookPageConnection: { upsert: jest.fn() },
      facebookConnection: {
        upsert: jest.fn().mockResolvedValue({ id: 'connection-id' }),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        upsert: jest.fn(),
      },
      facebookPageResource: {
        upsert: jest.fn().mockResolvedValue({ id: 'resource-id' }),
      },
      userPagePermission: { upsert: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
    );

    await service.handleCallback('code', 'valid-state');

    expect(tx.userPagePermission.upsert).toHaveBeenCalledWith({
      where: { userId_pageId: { userId: 'user-a', pageId: 'resource-id' } },
      create: {
        userId: 'user-a',
        pageId: 'resource-id',
        canView: true,
        canCreatePost: true,
        canReplyComment: true,
        canReplyMessage: true,
        canViewAnalytics: true,
      },
      update: {
        canView: true,
        canCreatePost: true,
        canReplyComment: true,
        canReplyMessage: true,
        canViewAnalytics: true,
      },
    });
  });

  it('does not grant itself page permissions when the connecting user is only a member', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-id',
      userId: 'user-a',
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    stateStore.deleteMany.mockResolvedValueOnce({ count: 1 });
    graph.exchangeCodeForToken.mockResolvedValueOnce({
      access_token: 'short',
      token_type: 'bearer',
    });
    graph.exchangeForLongLivedToken.mockResolvedValueOnce({
      access_token: 'long',
      token_type: 'bearer',
      expires_in: 3600,
    });
    graph.getProfile.mockResolvedValueOnce({ id: 'fb-user', name: 'FB User' });
    graph.getManagedPages.mockResolvedValueOnce({
      data: [{ id: 'fb-page', name: 'Page', access_token: 'page-token' }],
    });
    const tx = {
      facebookToken: { upsert: jest.fn() },
      facebookPage: { upsert: jest.fn().mockResolvedValue({ id: 'page-id' }) },
      facebookPageConnection: { upsert: jest.fn() },
      facebookConnection: {
        upsert: jest.fn().mockResolvedValue({ id: 'connection-id' }),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        upsert: jest.fn(),
      },
      facebookPageResource: {
        upsert: jest.fn().mockResolvedValue({ id: 'resource-id' }),
      },
      userPagePermission: { upsert: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
    );

    await service.handleCallback('code', 'valid-state');

    expect(tx.userPagePermission.upsert).not.toHaveBeenCalled();
  });

  it('stores one Page and two Page connections when two accounts share a Page', async () => {
    stateStore.findUnique
      .mockResolvedValueOnce({
        id: 'state-a',
        userId: 'user-a',
        consumedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      })
      .mockResolvedValueOnce({
        id: 'state-b',
        userId: 'user-b',
        consumedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      });
    stateStore.deleteMany.mockResolvedValue({ count: 1 });
    graph.exchangeCodeForToken.mockResolvedValue({
      access_token: 'short',
      token_type: 'bearer',
    });
    graph.exchangeForLongLivedToken.mockResolvedValue({
      access_token: 'long',
      token_type: 'bearer',
    });
    graph.getProfile
      .mockResolvedValueOnce({ id: 'account-a', name: 'Account A' })
      .mockResolvedValueOnce({ id: 'account-b', name: 'Account B' });
    graph.getManagedPages.mockResolvedValue({
      data: [{ id: 'shared-page', name: 'Shared Page', access_token: 'token' }],
    });

    const pageRecords = new Map<string, string>();
    const pageConnectionRecords = new Set<string>();
    const tx = {
      facebookToken: { upsert: jest.fn() },
      facebookPage: { upsert: jest.fn().mockResolvedValue({ id: 'page-id' }) },
      facebookPageConnection: { upsert: jest.fn() },
      facebookConnection: {
        upsert: jest.fn(
          (args: {
            where: { userId_facebookUserId: { facebookUserId: string } };
          }) =>
            Promise.resolve({
              id: `connection-${args.where.userId_facebookUserId.facebookUserId}`,
            }),
        ),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        upsert: jest.fn(
          (args: {
            where: {
              pageId_connectionId: { pageId: string; connectionId: string };
            };
          }) => {
            const key = `${args.where.pageId_connectionId.pageId}:${args.where.pageId_connectionId.connectionId}`;
            pageConnectionRecords.add(key);
            return Promise.resolve({ id: key });
          },
        ),
      },
      facebookPageResource: {
        upsert: jest.fn((args: { where: { facebookPageId: string } }) => {
          const id = pageRecords.get(args.where.facebookPageId) ?? 'page-id';
          pageRecords.set(args.where.facebookPageId, id);
          return Promise.resolve({ id });
        }),
      },
    };
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
    );

    await service.handleCallback('code-a', 'state-a');
    await service.handleCallback('code-b', 'state-b');

    expect(pageRecords.size).toBe(1);
    expect(pageConnectionRecords.size).toBe(2);
  });
  it('allows exactly one callback to consume a state under concurrency', async () => {
    let remaining = 1;
    stateStore.findUnique.mockResolvedValue({
      id: 'same-state',
      userId: 'user-a',
      expiresAt: new Date(Date.now() + 60000),
    });
    stateStore.updateMany.mockImplementation(async () => ({
      count: remaining-- > 0 ? 1 : 0,
    }));
    graph.exchangeCodeForToken.mockRejectedValue(
      new Error('stop after consumption'),
    );
    const results = await Promise.allSettled([
      service.handleCallback('code', 'state'),
      service.handleCallback('code', 'state'),
    ]);
    expect(graph.exchangeCodeForToken).toHaveBeenCalledTimes(1);
    expect(
      results.filter(
        (result) =>
          result.status === 'rejected' &&
          result.reason instanceof UnauthorizedException,
      ),
    ).toHaveLength(1);
    expect(stateStore.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'same-state',
        state: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: { gt: expect.any(Date) },
      },
      data: { state: expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
  });
  it('treats a duplicate callback for a completed state as idempotent', async () => {
    stateStore.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ expiresAt: new Date(Date.now() + 60_000) });

    await expect(
      service.handleCallback('duplicate-code', 'completed-state'),
    ).resolves.toBeUndefined();

    expect(graph.exchangeCodeForToken).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('retries MySQL upsert races without claiming state or exchanging code again', async () => {
    stateStore.findUnique.mockResolvedValueOnce({
      id: 'state-retry',
      userId: 'user-a',
      expiresAt: new Date(Date.now() + 60000),
    });
    stateStore.deleteMany.mockResolvedValueOnce({ count: 1 });
    graph.exchangeCodeForToken.mockResolvedValueOnce({ access_token: 'short' });
    graph.exchangeForLongLivedToken.mockResolvedValueOnce({
      access_token: 'long',
    });
    graph.getProfile.mockResolvedValueOnce({ id: 'fb-user', name: 'Account' });
    graph.getManagedPages.mockResolvedValueOnce({ data: [] });
    const tx = {
      facebookToken: { upsert: jest.fn() },
      facebookPage: { upsert: jest.fn() },
      facebookPageConnection: { upsert: jest.fn() },
      facebookConnection: {
        upsert: jest.fn().mockResolvedValue({ id: 'connection-id' }),
      },
      facebookPageAccessConnection: {
        updateMany: jest.fn(),
        upsert: jest.fn(),
      },
      facebookPageResource: { upsert: jest.fn() },
    };
    prisma.$transaction
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Race', {
          code: 'P2002',
          clientVersion: '5.22.0',
        }),
      )
      .mockImplementationOnce(
        async (callback: (client: typeof tx) => Promise<string[]>) =>
          callback(tx),
      );
    await service.handleCallback('code', 'state');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    // One atomic rotation claims the state and one marks it completed; the
    // transaction retry must not claim it a second time.
    expect(stateStore.updateMany).toHaveBeenCalledTimes(2);
    expect(graph.exchangeCodeForToken).toHaveBeenCalledTimes(1);
  });
});
