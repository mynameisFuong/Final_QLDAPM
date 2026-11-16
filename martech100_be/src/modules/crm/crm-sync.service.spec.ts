import { Subject } from 'rxjs';
import { CrmSyncService } from './crm-sync.service';

describe('CRM automatic cache reconciliation', () => {
  let service: CrmSyncService;
  let prisma: any;
  let profiles: any;
  let facebook: Subject<any>;
  let zalo: Subject<any>;
  beforeEach(() => {
    jest.useFakeTimers();
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'owner' }]) },
      crmActivity: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    profiles = {
      automaticSync: jest.fn().mockResolvedValue({ nextCursor: null }),
    };
    facebook = new Subject();
    zalo = new Subject();
    service = new CrmSyncService(
      prisma,
      profiles,
      { scope: jest.fn().mockResolvedValue({ scopeKey: 'user:owner' }) } as any,
      { stream: facebook } as any,
      { changes: zalo } as any,
    );
  });
  afterEach(() => {
    service.onModuleDestroy();
    jest.useRealTimers();
  });
  it('reconciles all three datasets on restart without provider calls', async () => {
    service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(5000);
    expect(profiles.automaticSync).toHaveBeenCalledTimes(3);
  });
  it('coalesces duplicate Facebook and Zalo cache events', async () => {
    service.onApplicationBootstrap();
    for (let i = 0; i < 100; i++) {
      facebook.next({ conversationId: 'c' });
      zalo.next({ type: 'message:new' });
    }
    await jest.advanceTimersByTimeAsync(5000);
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
  });
  it('bounds retries and records only a sanitized failure', async () => {
    profiles.automaticSync.mockRejectedValue(new Error('secret cookie'));
    const pending = service.reconcile();
    await jest.runAllTimersAsync();
    await pending;
    expect(profiles.automaticSync).toHaveBeenCalledTimes(9);
    expect(prisma.crmActivity.create).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(prisma.crmActivity.create.mock.calls)).not.toContain(
      'secret',
    );
  });
  it('continues a bounded backfill cursor and retries the same failed page', async () => {
    profiles.automaticSync.mockResolvedValue({ nextCursor: 'cursor' });
    await service.reconcile();
    await service.reconcile();
    expect(profiles.automaticSync).toHaveBeenCalledTimes(12);
    expect(profiles.automaticSync.mock.calls[6][1].after).toBe('cursor');
  });
  it('prevents concurrent reconciliation', async () => {
    let release!: (value: any) => void;
    prisma.user.findMany.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.reconcile();
    await service.reconcile();
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    release([]);
    await pending;
  });
  it('unsubscribes and cancels queued work on shutdown', async () => {
    service.onApplicationBootstrap();
    service.onModuleDestroy();
    facebook.next({});
    zalo.next({ type: 'connection:update' });
    await jest.runAllTimersAsync();
    await service.reconcile();
    expect(profiles.automaticSync).not.toHaveBeenCalled();
  });
});
