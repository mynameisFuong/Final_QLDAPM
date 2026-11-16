import { EventEmitter } from 'events';
import { API, Credentials } from 'zca-js';
import { ZaloPersonalConnectionManager } from './zalo-personal-connection.manager';
import { ZcaJsZaloPersonalConnector } from './zca-js-zalo-personal.connector';
import { ZaloPersonalLifecycleHandlers } from './zalo-personal.connector';
import { ZcaJsClient } from './zca-js-client.factory';

const CONNECTION_ID = '11111111-1111-4111-8111-111111111111';

const CREDENTIAL_ENVELOPE = JSON.stringify({
  version: 1,
  provider: 'zca-js',
  data: {
    cookie: [{ key: 'zpw_sek', value: 'secret' }],
    imei: 'test-imei',
    userAgent: 'test-user-agent',
  } satisfies Credentials,
});

function createApi() {
  const listener = new EventEmitter() as EventEmitter & {
    start: jest.Mock;
    stop: jest.Mock;
  };
  listener.start = jest.fn();
  listener.stop = jest.fn();
  return {
    api: {
      getOwnId: jest.fn(() => 'zalo-123'),
      fetchAccountInfo: jest.fn().mockResolvedValue({
        profile: { userId: 'zalo-123' },
      }),
      listener,
    } as unknown as API,
    listener,
  };
}

/**
 * Exercises the REAL manager + connector together (no mocking either one) —
 * this is the actual mechanism behind "auto-reconnects when dropped", and
 * had no direct test coverage of its own before: every other spec mocks one
 * side or the other, which would miss a wiring bug between them.
 */
describe('ZcaJsZaloPersonalConnector auto-recovery', () => {
  it('evicts a dead ERROR runtime and logs back in with the stored credential — the whole point of "auto-reconnect"', async () => {
    jest.useFakeTimers();
    const login = jest.fn();
    const client: jest.Mocked<ZcaJsClient> = { loginQR: jest.fn(), login };
    const factory = { create: jest.fn(() => client) };
    const manager = new ZaloPersonalConnectionManager(factory as never);
    const connector = new ZcaJsZaloPersonalConnector(manager);
    const lifecycle: jest.Mocked<ZaloPersonalLifecycleHandlers> = {
      onStateChange: jest.fn().mockResolvedValue(undefined),
      onConnected: jest.fn().mockResolvedValue(undefined),
      onConnectionClosed: jest.fn().mockResolvedValue(undefined),
      onError: jest.fn().mockResolvedValue(undefined),
    };

    // 1. Cold start (e.g. right after a process restart): nothing live in
    // memory yet, so the first status check must restore from the stored
    // credential.
    const { api: firstApi, listener: firstListener } = createApi();
    login.mockResolvedValueOnce(firstApi);

    const first = await connector.getConnectionStatus({
      userId: 'user-a',
      connectionId: CONNECTION_ID,
      credential: CREDENTIAL_ENVELOPE,
      lifecycle,
    });

    expect(first).toEqual(
      expect.objectContaining({ connected: true, state: 'CONNECTED' }),
    );
    expect(login).toHaveBeenCalledTimes(1);
    expect(firstListener.start).toHaveBeenCalledWith({ retryOnClose: false });

    // 2. The socket drops for good — zca-js's own `retryOnClose` already
    // exhausted by the time this fires (see Listener.start in zca-js), so
    // nothing further happens on its own.
    firstListener.emit('closed');
    expect(manager.getStatus(CONNECTION_ID)).toEqual(
      expect.objectContaining({ state: 'ERROR' }),
    );

    // 3. The next status check (what the event-driven handler, a page load,
    // or the background poll all funnel into) must notice the dead runtime,
    // throw it away, and log back in again with the SAME stored credential
    // — not just keep echoing the stale ERROR status forever.
    const { api: secondApi, listener: secondListener } = createApi();
    login.mockResolvedValueOnce(secondApi);

    await jest.advanceTimersByTimeAsync(3_001);
    const second = await connector.getConnectionStatus({
      userId: 'user-a',
      connectionId: CONNECTION_ID,
      credential: CREDENTIAL_ENVELOPE,
      lifecycle,
    });

    expect(second).toEqual(
      expect.objectContaining({ connected: true, state: 'CONNECTED' }),
    );
    expect(login).toHaveBeenCalledTimes(2);
    expect(secondListener.start).toHaveBeenCalledWith({ retryOnClose: false });
    connector.onModuleDestroy();
    jest.useRealTimers();
  });

  it('does not loop forever retrying a credential that is genuinely dead', async () => {
    const login = jest.fn().mockRejectedValue({ status: 401 });
    const client: jest.Mocked<ZcaJsClient> = { loginQR: jest.fn(), login };
    const factory = { create: jest.fn(() => client) };
    const manager = new ZaloPersonalConnectionManager(factory as never);
    const connector = new ZcaJsZaloPersonalConnector(manager);
    const lifecycle: jest.Mocked<ZaloPersonalLifecycleHandlers> = {
      onStateChange: jest.fn().mockResolvedValue(undefined),
      onConnected: jest.fn().mockResolvedValue(undefined),
      onConnectionClosed: jest.fn().mockResolvedValue(undefined),
      onError: jest.fn().mockResolvedValue(undefined),
    };

    const status = await connector.getConnectionStatus({
      userId: 'user-a',
      connectionId: CONNECTION_ID,
      credential: CREDENTIAL_ENVELOPE,
      lifecycle,
    });

    expect(status).toEqual(expect.objectContaining({ state: 'AUTH_REQUIRED' }));
    expect(login).toHaveBeenCalledTimes(1);
    expect(manager.getStatus(CONNECTION_ID)).toBeNull();
    connector.onModuleDestroy();
  });
});
