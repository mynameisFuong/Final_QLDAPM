import { TikTokSyncService } from './tiktok-sync.service';

describe('TikTok persistence sync', () => {
  function setup() {
    const account = {
      id: 'a',
      openId: 'open-a',
      connectionType: 'OAUTH',
      accessToken: 'encrypted',
      refreshToken: 'encrypted-refresh',
      accessExpiresAt: new Date(Date.now() + 3600_000),
      refreshExpiresAt: new Date(Date.now() + 86400_000),
      scopes: ['video.list', 'user.info.stats'],
    };
    const prisma: any = {
      tikTokAccount: {
        update: jest.fn().mockResolvedValue(account),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        delete: jest.fn().mockResolvedValue(account),
      },
      tikTokVideo: {
        upsert: jest.fn().mockResolvedValue({ id: 'video-row' }),
        deleteMany: jest.fn(),
      },
      tikTokFollowerSnapshot: { upsert: jest.fn().mockResolvedValue({}) },
      tikTokVideoMetricSnapshot: { upsert: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction = jest.fn((operation: any) =>
      typeof operation === 'function'
        ? operation(prisma)
        : Promise.all(operation),
    );
    const api: any = {
      profile: jest.fn().mockResolvedValue({
        open_id: 'open-a',
        display_name: 'Channel A',
        follower_count: 5,
      }),
      videos: jest.fn().mockResolvedValue({
        videos: [{ id: 'v', view_count: 3_000_000_000 }],
        hasMore: false,
      }),
      token: jest.fn(),
      revoke: jest.fn().mockResolvedValue(true),
    };
    const encryption: any = {
      decrypt: jest.fn().mockReturnValue('access'),
      encrypt: jest.fn().mockReturnValue('encrypted-new'),
    };
    const query: any = { account: jest.fn().mockResolvedValue(account) };
    const config: any = { get: jest.fn().mockReturnValue(2) };
    const publicChannels: any = { syncAccount: jest.fn() };
    return {
      prisma,
      api,
      account,
      service: new TikTokSyncService(
        prisma,
        api,
        encryption,
        query,
        config,
        publicChannels,
      ),
    };
  }
  it('upserts counters and a daily follower snapshot, with successful sync metadata', async () => {
    const { service, prisma, api } = setup();
    await service.syncAccount('open-a');
    expect(api.token).not.toHaveBeenCalled();
    expect(prisma.tikTokVideo.upsert.mock.calls[0][0].create.views).toBe(
      3_000_000_000n,
    );
    expect(prisma.tikTokFollowerSnapshot.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.tikTokVideoMetricSnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          videoId_date: expect.objectContaining({ videoId: 'video-row' }),
        }),
        create: expect.objectContaining({ views: 3_000_000_000n }),
      }),
    );
    expect(prisma.tikTokAccount.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastSyncStatus: 'SUCCESS',
          lastSyncError: null,
        }),
      }),
    );
  });
  it('deduplicates concurrent manual and cron pulls for the same account', async () => {
    const { service, api } = setup();
    await Promise.all([
      service.syncAccount('open-a'),
      service.syncAccount('open-a'),
    ]);
    expect(api.profile).toHaveBeenCalledTimes(1);
    expect(api.videos).toHaveBeenCalledTimes(1);
  });
  it('revokes the provider token and deletes the authorized account on disconnect', async () => {
    const { service, prisma, api } = setup();
    await expect(
      service.disconnect('open-a', {
        id: 'admin-a',
        username: 'admin-a',
        email: 'admin-a@example.com',
        role: 'admin',
      }),
    ).resolves.toEqual({ disconnected: true, revoked: true, warning: null });
    expect(api.revoke).toHaveBeenCalledWith('access');
    expect(prisma.tikTokAccount.delete).toHaveBeenCalledWith({
      where: { id: 'a' },
    });
  });
  it('retains old videos and records a partial failure when the provider fails', async () => {
    const { service, prisma, api } = setup();
    api.videos.mockRejectedValue(
      new Error('remote credentials must not be persisted'),
    );
    await expect(service.syncAccount('open-a')).rejects.toThrow();
    expect(prisma.tikTokVideo.deleteMany).not.toHaveBeenCalled();
    const metadata = prisma.tikTokAccount.update.mock.calls.at(-1)[0].data;
    expect(metadata.lastSyncStatus).toBe('PARTIAL');
    expect(metadata.lastSyncError).not.toContain('remote credentials');
  });
  it('stops cyclic pagination and reports incomplete data', async () => {
    const { service, api, prisma } = setup();
    api.videos.mockResolvedValue({
      videos: [{ id: 'v' }],
      hasMore: true,
      cursor: 10,
    });
    await expect(service.syncAccount('open-a')).rejects.toThrow();
    expect(api.videos).toHaveBeenCalledTimes(2);
    expect(
      prisma.tikTokAccount.update.mock.calls.at(-1)[0].data.syncTruncated,
    ).toBe(true);
  });
});
