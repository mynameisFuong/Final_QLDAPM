import { PrismaService } from '../../prisma/prisma.service';
import { publicAccount, TikTokQueryService } from './tiktok-query.service';

const account = {
  id: 'a',
  openId: 'open-a',
  displayName: 'Channel A',
  connectionType: 'OAUTH' as const,
  publicUsername: null,
  publicChannelUrl: null,
  scopes: ['video.list', 'user.info.stats'],
  accessToken: 'SECRET_ACCESS',
  refreshToken: 'SECRET_REFRESH',
  accessExpiresAt: new Date(),
  refreshExpiresAt: new Date(),
  connectedAt: new Date(),
  updatedAt: new Date(),
  lastSyncedAt: new Date(),
  lastSyncStatus: 'SUCCESS',
  lastSyncError: null,
  syncTruncated: false,
  followerCount: 12n,
  followingCount: 2n,
  likesCount: 5n,
  videoCount: 1n,
  avatarUrl: null,
  unionId: null,
  connectedById: null,
  orgId: null,
};

describe('TikTok database queries', () => {
  const actor = { id: 'admin-a', role: 'admin' as const };
  let prisma: any;
  let query: TikTokQueryService;
  beforeEach(() => {
    prisma = {
      tikTokAccount: {
        findMany: jest.fn().mockResolvedValue([account]),
        findFirst: jest.fn().mockResolvedValue(account),
      },
      tikTokVideo: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      tikTokFollowerSnapshot: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      tikTokVideoMetricSnapshot: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    query = new TikTokQueryService(
      prisma as PrismaService,
      {
        accountWhere: jest.fn(async (current, adminId) =>
          current?.id === 'root'
            ? adminId
              ? { connectedById: adminId }
              : {}
            : { connectedById: current?.id },
        ),
      } as any,
    );
  });
  it('lists stored metadata without ever returning encrypted credentials', async () => {
    const result = await query.accounts(actor);
    expect(result[0].openId).toBe('open-a');
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(publicAccount(account)).not.toHaveProperty('accessToken');
    expect(prisma.tikTokAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { connectedById: 'admin-a' } }),
    );
  });
  it('lets an org admin aggregate all owners or select one admin', async () => {
    const orgAdmin = { id: 'root', role: 'admin' as const };
    await query.accounts(orgAdmin);
    expect(prisma.tikTokAccount.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: {} }),
    );
    await query.accounts(orgAdmin, 'admin-b');
    expect(prisma.tikTokAccount.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { connectedById: 'admin-b' } }),
    );
  });
  it('returns an empty, database-backed report without triggering a provider call', async () => {
    prisma.tikTokAccount.findMany.mockResolvedValue([]);
    const result = await query.marketing(actor, 30);
    expect(result.source).toBe('database');
    expect(result.videos).toEqual([]);
    expect(result.summary.engagementRate).toBeNull();
    expect(result.summary.followerGrowth).toBeNull();
  });
  it('reads persisted counters beyond MySQL INT and computes weighted ER', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue([
      {
        id: 'row',
        accountId: 'a',
        videoId: 'v',
        account,
        publishedAt: new Date(),
        syncedAt: new Date(),
        views: 3_000_000_000n,
        likes: 300_000_000n,
        comments: 0n,
        shares: 0n,
      },
    ]);
    const result = await query.marketing(actor, 30);
    expect(result.summary.views).toBe(3_000_000_000);
    expect(result.summary.engagementRate).toBe(10);
    expect(result.videos[0].accountOpenId).toBe('open-a');
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it('groups persisted metrics by the actual Vietnam publish day', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue([
      {
        id: 'video-row',
        videoId: 'v',
        accountId: 'a',
        account,
        publishedAt: new Date('2026-10-01T03:00:00.000Z'),
        syncedAt: new Date(),
        views: 100n,
        likes: 10n,
        comments: 4n,
        shares: 2n,
      },
      {
        id: 'video-row-2',
        videoId: 'v2',
        accountId: 'a',
        account,
        publishedAt: new Date('2026-10-01T16:30:00.000Z'),
        syncedAt: new Date('2026-10-15T02:00:00.000Z'),
        views: 50n,
        likes: 5n,
        comments: 1n,
        shares: 1n,
      },
    ]);

    const result = await query.marketing(actor, 30, '2026-10-01', '2026-10-15');

    expect(result.metricsTimeline).toEqual([
      expect.objectContaining({
        date: '2026-10-01',
        accountOpenId: 'open-a',
        videoCount: 2,
        views: 150,
        interactions: 23,
      }),
    ]);
  });
  it('compares accounts by publish period and groups videos from the same day', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue([
      {
        accountId: 'a',
        publishedAt: new Date('2026-09-20T03:00:00.000Z'),
        syncedAt: new Date('2026-10-15T02:00:00.000Z'),
        views: 100n,
        likes: 10n,
        comments: 4n,
        shares: 2n,
      },
      {
        accountId: 'a',
        publishedAt: new Date('2026-10-09T03:00:00.000Z'),
        syncedAt: new Date('2026-10-15T02:00:00.000Z'),
        views: 170n,
        likes: 16n,
        comments: 7n,
        shares: 5n,
      },
      {
        accountId: 'a',
        publishedAt: new Date('2026-10-09T14:00:00.000Z'),
        syncedAt: new Date('2026-10-15T03:00:00.000Z'),
        views: 30n,
        likes: 3n,
        comments: 1n,
        shares: 1n,
      },
    ]);

    const result = await query.growth(actor, 30, '2026-10-01', '2026-10-15');

    expect(result.storage).toMatchObject({
      currentVideoRows: 2,
      previousVideoRows: 1,
    });
    expect(result.basis).toBe('video_published_at');
    expect(result.accounts[0]).toMatchObject({
      activeDays: 1,
      current: { videos: 2, views: 200, interactions: 33, comments: 8 },
      previous: { videos: 1, views: 100, interactions: 16, comments: 4 },
      change: { videos: 1, views: 100, interactions: 17, comments: 4 },
    });
    expect(result.accounts[0].timeline).toEqual([
      expect.objectContaining({
        date: '2026-10-09',
        videos: 2,
        views: 200,
      }),
    ]);
  });
  it('keeps unavailable view counts unavailable', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue([
      {
        videoId: 'v',
        account,
        publishedAt: null,
        syncedAt: new Date(),
        views: null,
        likes: null,
        comments: null,
        shares: null,
      },
    ]);
    expect(
      (await query.marketing(actor, 7)).videos[0].view_count,
    ).toBeUndefined();
  });
  it('uses an actual historical baseline for follower growth', async () => {
    prisma.tikTokFollowerSnapshot.findFirst
      .mockResolvedValueOnce({
        id: 'old',
        followerCount: 7n,
        capturedAt: new Date('2026-01-01'),
      })
      .mockResolvedValueOnce({
        id: 'new',
        followerCount: 12n,
        capturedAt: new Date(),
      });
    const result = await query.marketing(actor, 30);
    expect(result.summary.followerGrowth).toBe(5);
    expect(result.accountStats[0]).toHaveProperty('admin');
  });
  it('filters a custom range using inclusive Vietnam calendar dates', async () => {
    await query.marketing(actor, 30, '2026-01-29', '2026-04-18');
    expect(prisma.tikTokVideo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          publishedAt: {
            gte: new Date('2026-01-28T17:00:00.000Z'),
            lt: new Date('2026-04-18T17:00:00.000Z'),
          },
        }),
      }),
    );
    await expect(
      query.marketing(actor, 30, '2026-02-30', '2026-04-18'),
    ).rejects.toThrow('không hợp lệ');
    await expect(
      query.marketing(actor, 30, '2026-04-19', '2026-04-18'),
    ).rejects.toThrow('trước');
  });
  it('paginates stored videos with one extra row to detect another page', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue(
      Array.from({ length: 21 }, (_, index) => ({
        videoId: String(index),
        views: 0n,
        likes: 0n,
        comments: 0n,
        shares: 0n,
        publishedAt: null,
        syncedAt: new Date(),
      })),
    );
    const result = await query.videos('open-a', actor, 20);
    expect(result.videos).toHaveLength(20);
    expect(result.cursor).toBe(40);
    expect(result.hasMore).toBe(true);
    expect(prisma.tikTokVideo.findMany.mock.calls[0][0].skip).toBe(20);
  });
  it('lists videos across every accessible account with database filters', async () => {
    prisma.tikTokVideo.findMany.mockResolvedValue([
      {
        videoId: 'video-1',
        title: 'Campaign launch',
        views: 1500n,
        likes: 20n,
        comments: 3n,
        shares: 2n,
        publishedAt: new Date('2026-10-08T03:00:00.000Z'),
        syncedAt: new Date(),
        account: { ...account, connectedBy: null },
      },
    ]);
    prisma.tikTokVideo.count.mockResolvedValue(1);

    const result = await query.allVideos(actor, {
      accountOpenId: 'open-a',
      query: 'campaign',
      contentType: 'VIDEO',
      sourceType: 'POST',
      from: '2026-10-01',
      to: '2026-10-10',
      minViews: 1000,
      sort: 'views',
    });

    expect(result.total).toBe(1);
    expect(result.videos[0].account.openId).toBe('open-a');
    expect(prisma.tikTokVideo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 25,
        orderBy: [{ views: 'desc' }, { publishedAt: 'desc' }],
      }),
    );
    expect(prisma.tikTokVideo.count).toHaveBeenCalled();
  });
  it('does not rank videos when the actor has no authorized accounts', async () => {
    prisma.tikTokAccount.findMany.mockResolvedValue([]);
    prisma.$queryRaw = jest.fn();
    const result = await query.allVideos(actor, {
      sort: 'engagement',
      accountOpenId: 'outside-tenant',
    });
    expect(result.videos).toEqual([]);
    expect(result.total).toBe(0);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.tikTokAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { connectedById: 'admin-a', openId: 'outside-tenant' },
      }),
    );
  });

  it('paginates total engagement in database order and retains all filters and tenant scope', async () => {
    const ranked = Array.from({ length: 25 }, (_, i) => ({ id: `row-${i}` }));
    prisma.$queryRaw = jest.fn().mockResolvedValue(ranked);
    prisma.tikTokVideo.findMany.mockResolvedValue(
      [...ranked].reverse().map((row) => ({
        ...row,
        videoId: `video-${row.id}`,
        accountId: 'a',
        account,
        publishedAt: new Date('2026-11-15T00:00:00Z'),
        syncedAt: new Date(),
        views: 100n,
        likes: 3n,
        comments: 2n,
        shares: 1n,
      })),
    );
    prisma.tikTokVideo.count.mockResolvedValue(72);
    const keyword = "%' OR 1=1 --";
    const result = await query.allVideos(actor, {
      sort: 'engagement',
      cursor: 24,
      accountOpenId: 'open-a',
      query: keyword,
      contentType: 'PHOTO',
      sourceType: 'POST',
      minViews: 100,
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(result.videos.map((video) => video.id)).toEqual(
      ranked.slice(0, 24).map((row) => `video-${row.id}`),
    );
    expect(result).toMatchObject({ total: 72, cursor: 48, hasMore: true });
    const sql = prisma.$queryRaw.mock.calls[0][0];
    expect(sql.sql).toContain(
      'COALESCE(v.likes, 0) + COALESCE(v.comments, 0) + COALESCE(v.shares, 0)',
    );
    expect(sql.sql).toContain('LIMIT 25 OFFSET ?');
    expect(sql.sql).not.toContain(keyword);
    expect(sql.values).toEqual(
      expect.arrayContaining(['a', 'PHOTO', 'POST', 100, 24]),
    );
    expect(prisma.tikTokVideo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 0,
        take: 25,
        where: {
          AND: [
            expect.objectContaining({
              contentType: 'PHOTO',
              sourceType: 'POST',
              views: { gte: 100n },
            }),
            { id: { in: ranked.map((row) => row.id) } },
          ],
        },
      }),
    );
    const scope =
      prisma.tikTokVideo.findMany.mock.calls[0][0].where.AND[0].AND[0].account;
    expect(scope).toEqual({ connectedById: 'admin-a', openId: 'open-a' });
  });
});
