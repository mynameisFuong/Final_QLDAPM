import { TikTokController } from './tiktok.controller';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';

describe('TikTok OAuth and database endpoints', () => {
  it('keeps reads and sync protected by the backend global JWT guard', () => {
    for (const method of [
      'accounts',
      'connectPublicAccount',
      'account',
      'videos',
      'videoMedia',
      'contentArtwork',
      'contentMusic',
      'marketing',
      'listComments',
      'importComments',
      'commentSyncStatus',
      'syncComments',
      'startBusiness',
      'creatorInfo',
      'posts',
      'createPost',
      'uploadPostChunk',
      'postStatus',
      'synchronize',
      'start',
    ] as const) {
      expect(
        Reflect.getMetadata(IS_PUBLIC_KEY, TikTokController.prototype[method]),
      ).not.toBe(true);
    }
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, TikTokController.prototype.callback),
    ).toBe(true);
    expect(
      Reflect.getMetadata(
        IS_PUBLIC_KEY,
        TikTokController.prototype.businessCallback,
      ),
    ).toBe(true);
  });
  it('rejects an expired or replayed state before exchanging an authorization code', async () => {
    const prisma: any = {
      tikTokOAuthState: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'user' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const sync: any = { connect: jest.fn() };
    const controller = new TikTokController(
      prisma,
      {} as any,
      {} as any,
      {} as any,
      sync,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(
      controller.callback({ state: 'already-consumed', code: 'code' }),
    ).rejects.toThrow();
    expect(sync.connect).not.toHaveBeenCalled();
  });
  it('rejects replayed Business OAuth state before exchanging a code', async () => {
    const prisma: any = {
      tikTokBusinessOAuthState: {
        findUnique: jest.fn().mockResolvedValue({ accountId: 'a' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const businessComments: any = { connect: jest.fn() };
    const controller = new TikTokController(
      prisma,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      businessComments,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(
      controller.businessCallback({ state: 'replayed', auth_code: 'code' }),
    ).rejects.toThrow();
    expect(businessComments.connect).not.toHaveBeenCalled();
  });
  it('starts bulk synchronization in the background and reports progress', async () => {
    let finishSync!: () => void;
    const pendingSync = new Promise<void>((resolve) => {
      finishSync = resolve;
    });
    const query: any = {
      accounts: jest
        .fn()
        .mockResolvedValue([{ openId: 'open-a', displayName: 'Channel A' }]),
    };
    const sync: any = { syncAccount: jest.fn(() => pendingSync) };
    const businessComments: any = {
      status: jest.fn().mockResolvedValue({ authorized: false }),
      syncAccount: jest.fn(),
    };
    const controller = new TikTokController(
      {} as any,
      {} as any,
      query,
      sync,
      {} as any,
      {} as any,
      businessComments,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const user = {
      id: 'admin-a',
      username: 'admin-a',
      email: 'admin@example.com',
      role: 'admin' as const,
    };

    const started = await controller.synchronize(user, {});

    expect(started).toMatchObject({
      accepted: true,
      reused: false,
      job: { status: 'running', total: 1, completed: 0 },
    });
    expect(controller.bulkSyncStatus(user)).toMatchObject({
      job: { status: 'running', completed: 0 },
    });

    finishSync();
    await pendingSync;
    await new Promise((resolve) => setImmediate(resolve));
    expect(controller.bulkSyncStatus(user)).toMatchObject({
      job: { status: 'completed', completed: 1, succeeded: 1 },
    });
  });
  it('reuses a running bulk synchronization job', async () => {
    const query: any = {
      accounts: jest
        .fn()
        .mockResolvedValue([{ openId: 'open-a', displayName: 'Channel A' }]),
    };
    const sync: any = { syncAccount: jest.fn(() => new Promise(() => {})) };
    const controller = new TikTokController(
      {} as any,
      {} as any,
      query,
      sync,
      {} as any,
      {} as any,
      { status: jest.fn() } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const user = {
      id: 'admin-a',
      username: 'admin-a',
      email: 'admin@example.com',
      role: 'admin' as const,
    };

    const first = await controller.synchronize(user, {});
    const second = await controller.synchronize(user, {});

    expect(second).toMatchObject({
      accepted: true,
      reused: true,
      job: { id: (first as any).job.id, status: 'running' },
    });
    expect(sync.syncAccount).toHaveBeenCalledTimes(1);
  });
});
