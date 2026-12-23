import { METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { UserRole } from '@prisma/client';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TikTokController } from './tiktok.controller';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';

describe('TikTok OAuth and database endpoints', () => {
  it('allows members scoped reads, connections and public comment sync and keeps administration restricted', () => {
    const guard = new RolesGuard(new Reflector());
    const memberRoutes = new Set([
      'accounts',
      'account',
      'hubSummary',
      'marketing',
      'growth',
      'videosAcrossAccounts',
      'videos',
      'videoMedia',
      'contentArtwork',
      'contentMusic',
      'listComments',
      'connectPublicAccount',
      'start',
      'syncPublicComments',
      'synchronize',
    ]);
    for (const [name, descriptor] of Object.entries(
      Object.getOwnPropertyDescriptors(TikTokController.prototype),
    )) {
      const handler = descriptor.value;
      if (
        typeof handler !== 'function' ||
        !Reflect.hasOwnMetadata(METHOD_METADATA, handler)
      )
        continue;
      if (['callback', 'businessCallback'].includes(name)) continue;
      const allowed = (role: UserRole) =>
        guard.canActivate(
          new ExecutionContextHost(
            [{ user: { role } }],
            TikTokController,
            handler,
          ),
        );
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).not.toBe(true);
      expect(allowed(UserRole.admin)).toBe(true);
      expect({ name, allowed: allowed(UserRole.member) }).toEqual({
        name,
        allowed: memberRoutes.delete(name),
      });
    }
    expect([...memberRoutes]).toEqual([]);
  });

  it('allows organization admins to sync one accessible OAuth account only', async () => {
    const user = { id: 'u', role: UserRole.member, username: 'u', email: 'u@example.com' };
    const account = jest.fn().mockResolvedValue({ orgId: 'a', connectionType: 'OAUTH' });
    const findUnique = jest.fn().mockResolvedValue({ role: 'ADMIN' });
    const syncAccount = jest.fn();
    const controller = Object.assign(Object.create(TikTokController.prototype), {
      prisma: { organizationMember: { findUnique } },
      query: { account, accounts: jest.fn().mockResolvedValue([]) },
      sync: { syncAccount },
      businessComments: { status: jest.fn().mockResolvedValue({ authorized: false }) },
    }) as TikTokController;
    const one = { openId: 'channel' };
    await expect(controller.synchronize(user, {})).rejects.toMatchObject({ status: 403 });
    await expect(controller.synchronize(user, { ...one, adminId: 'u' })).rejects.toMatchObject({ status: 403 });
    await expect(controller.synchronize({ ...user, delegated: { orgId: 'a', scopes: [] } }, one)).rejects.toMatchObject({ status: 403 });
    for (const denied of [null, { role: 'MEMBER' }]) {
      findUnique.mockResolvedValueOnce(denied);
      await expect(controller.synchronize(user, one)).rejects.toMatchObject({ status: 403 });
    }
    for (const row of [{ orgId: null, connectionType: 'OAUTH' }, { orgId: 'a', connectionType: 'PUBLIC_CRAWL' }]) {
      account.mockResolvedValueOnce(row);
      await expect(controller.synchronize(user, one)).rejects.toMatchObject({ status: 403 });
    }
    account.mockRejectedValueOnce(new Error('inaccessible'));
    await expect(controller.synchronize(user, one)).rejects.toThrow('inaccessible');
    expect(syncAccount).not.toHaveBeenCalled();
    await controller.synchronize(user, one);
    expect(account).toHaveBeenCalledWith('channel', user);
    expect(findUnique).toHaveBeenCalledWith({
      where: { orgId_userId: { orgId: 'a', userId: 'u' } },
      select: { role: true },
    });
    expect(syncAccount).toHaveBeenCalledTimes(1);
    expect(syncAccount).toHaveBeenCalledWith('channel');
  });

  it('checks membership before starting either connection and validates the video before syncing', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const channel = jest.fn();
    const syncVideo = jest.fn();
    const video = jest.fn().mockRejectedValue(new Error('not accessible'));
    const controller = Object.assign(
      Object.create(TikTokController.prototype),
      {
        prisma: { organizationMember: { findMany } },
        query: { video },
        publicChannels: { connect: channel },
        publicComments: { syncVideo },
      },
    ) as TikTokController;
    const user = {
      id: 'me',
      role: UserRole.member,
      username: 'me',
      email: 'me@example.invalid',
    };
    const body = { orgId: 'a', channelUrl: '@channel' };
    await expect(controller.start(user, body)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      controller.connectPublicAccount(user, body),
    ).rejects.toMatchObject({ status: 403 });
    expect(channel).not.toHaveBeenCalled();
    findMany.mockResolvedValueOnce([{ orgId: 'a' }]);
    await controller.connectPublicAccount(user, body);
    expect(channel).toHaveBeenCalledWith('@channel', user, 'a');
    await expect(
      controller.syncPublicComments(user, 'other', '123'),
    ).rejects.toThrow('not accessible');
    expect(syncVideo).not.toHaveBeenCalled();
  });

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

describe('TikTok signed photo URLs', () => {
  const token = jest.fn().mockResolvedValue({ value: 'session' });
  const controller = Object.assign(Object.create(TikTokController.prototype), {
    sessionToken: { token },
  });
  afterEach(() => {
    jest.restoreAllMocks();
    token.mockClear();
  });

  it('reads US CDN photos without forwarding the session or following redirects', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('photo'));
    const url =
      'https://p16-common-sign.tiktokcdn-us.com/photo.jpeg?signature=test';
    await controller.fetchTikTokMedia(url);
    expect(token).not.toHaveBeenCalled();
    expect(request.mock.calls[0][0].toString()).toBe(url);
    expect(request.mock.calls[0][1]?.redirect).toBe('error');
    expect(request.mock.calls[0][1]?.headers).not.toHaveProperty('Cookie');
  });

  it.each([
    'http://p16-common-sign.tiktokcdn-us.com/a',
    'https://other-tiktokcdn-us.com/a',
    'https://p16.tiktokcdn-us.com.example.org/a',
    'https://p16.tiktokcdn-us.com:8888/a',
  ])('rejects an untrusted media URL %s', async (url) => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response());
    await expect(controller.fetchTikTokMedia(url)).rejects.toMatchObject({
      status: 400,
    });
    expect(request).not.toHaveBeenCalled();
  });
});
