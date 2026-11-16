import { ZaloInboxSyncService } from './zalo-inbox-sync.service';

describe('recovery backfill and ingest (mock provider)', () => {
  afterEach(() => jest.useRealTimers());
  function harness() {
    let state!: (event: any) => void;
    let incoming!: (event: any) => void;
    const prisma = {
      zaloPersonalConnection: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'a',
          connectionId: 's',
          status: 'CONNECTED',
          timelineCursorUser: 'old-cursor',
          timelineCursorGroup: 'old-cursor',
          timelineExhaustedUser: true,
          timelineExhaustedGroup: true,
        }),
      },
    };
    const connector = {
      onConnectionState: (cb: any) => {
        state = cb;
        return jest.fn();
      },
      onMessage: (cb: any) => {
        incoming = cb;
        return jest.fn();
      },
      onUndo: () => jest.fn(),
      onReaction: () => jest.fn(),
      onSeen: () => jest.fn(),
      fetchRecentInbox: jest
        .fn()
        .mockResolvedValue({ threads: [], messages: [] }),
      fetchOldMessages: jest.fn().mockResolvedValue([]),
      listAliases: jest.fn(),
    };
    const events = { emit: jest.fn() };
    const service = new ZaloInboxSyncService(
      prisma as never,
      connector as never,
      {} as never,
      events as never,
    );
    return {
      service,
      connector,
      events,
      state: (e: any) => state(e),
      incoming: (e: any) => incoming(e),
    };
  }
  it('starts from the current head after reconnect, coalesces duplicates, reports incomplete coverage', async () => {
    jest.useFakeTimers();
    const h = harness();
    h.service.onModuleInit();
    const event = { userId: 'u', connectionId: 's', state: 'CONNECTED' };
    h.state(event);
    h.state(event);
    await jest.advanceTimersByTimeAsync(5_001);
    expect(h.connector.fetchRecentInbox).toHaveBeenCalledTimes(1);
    expect(h.connector.fetchOldMessages).toHaveBeenCalledWith(
      's',
      'USER',
      null,
    );
    expect(h.connector.fetchOldMessages).toHaveBeenCalledWith(
      's',
      'GROUP',
      null,
    );
    expect(h.connector.listAliases).not.toHaveBeenCalled();
    expect(h.events.emit).toHaveBeenCalledWith(
      'u',
      'sync:status',
      expect.objectContaining({ completeHistory: false }),
    );
    h.service.onModuleDestroy();
  });
  it('retries only persistence, preserves per-account ordering, cancels scheduled backfill on disconnect', async () => {
    jest.useFakeTimers();
    const h = harness();
    const ingest = jest
      .spyOn(h.service, 'ingest')
      .mockRejectedValueOnce(new Error('DB offline'))
      .mockResolvedValue(undefined);
    h.service.onModuleInit();
    h.incoming({ userId: 'u', connectionId: 's', messageId: '1' });
    h.incoming({ userId: 'u', connectionId: 's', messageId: '2' });
    h.state({ userId: 'u', connectionId: 's', state: 'CONNECTED' });
    h.state({ userId: 'u', connectionId: 's', state: 'DISCONNECTED' });
    await jest.advanceTimersByTimeAsync(5_001);
    expect(ingest.mock.calls.map(([e]) => e.messageId)).toEqual([
      '1',
      '1',
      '2',
    ]);
    expect(h.connector.fetchRecentInbox).not.toHaveBeenCalled();
    h.service.onModuleDestroy();
  });
});
