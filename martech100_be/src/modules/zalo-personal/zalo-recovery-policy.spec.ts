import { EventEmitter } from 'events';
import { API } from 'zca-js';
import {
  ZaloRecoveryPolicy,
  requiresZaloAuthentication,
} from './zalo-recovery-policy';
import { ZaloPersonalConnectionManager } from './zalo-personal-connection.manager';
import { ZcaJsZaloPersonalConnector } from './zca-js-zalo-personal.connector';

const id = '11111111-1111-4111-8111-111111111111';
const credential = JSON.stringify({
  version: 1,
  provider: 'zca-js',
  data: {
    cookie: [{ key: 'cookie', value: 'test' }],
    imei: 'test',
    userAgent: 'test',
  },
});
function api(uid = 'nick-a') {
  const listener = Object.assign(new EventEmitter(), {
    start: jest.fn(),
    stop: jest.fn(),
  });
  return {
    listener,
    api: {
      listener,
      getOwnId: () => uid,
      fetchAccountInfo: jest
        .fn()
        .mockResolvedValue({ profile: { userId: uid } }),
    } as unknown as API,
  };
}
function harness(login = jest.fn()) {
  const manager = new ZaloPersonalConnectionManager({
    create: () => ({ login }),
  } as never);
  const connector = new ZcaJsZaloPersonalConnector(manager);
  const lifecycle = {
    onStateChange: jest.fn().mockResolvedValue(undefined),
    onConnected: jest.fn(),
  };
  return {
    manager,
    connector,
    login,
    context: { userId: 'owner', connectionId: id, credential, lifecycle },
  };
}
describe('bounded session recovery (mock SDK, no real login)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  it.each([3000, 3003])(
    'requires fresh QR after provider close %i without disturbing another nick',
    async (code) => {
      const replaced = api(),
        unaffected = api('nick-b');
      const h = harness(
        jest
          .fn()
          .mockResolvedValueOnce(replaced.api)
          .mockResolvedValueOnce(unaffected.api),
      );
      await h.connector.getConnectionStatus(h.context);
      await h.connector.getConnectionStatus({
        ...h.context,
        connectionId: '22222222-2222-4222-8222-222222222222',
      });
      replaced.listener.emit('closed', code, 'provider closed connection');
      expect(await h.connector.getConnectionStatus(h.context)).toMatchObject({
        connected: false,
        state: 'AUTH_REQUIRED',
      });
      replaced.listener.emit('connected');
      await jest.advanceTimersByTimeAsync(200_000);
      expect(await h.connector.getConnectionStatus(h.context)).toMatchObject({
        connected: false,
        state: 'AUTH_REQUIRED',
      });
      expect(h.login).toHaveBeenCalledTimes(2);
      expect(unaffected.listener.stop).not.toHaveBeenCalled();
      expect(h.context.lifecycle.onStateChange).toHaveBeenCalledWith({
        connectionId: id,
        state: 'AUTH_REQUIRED',
      });
      h.connector.onModuleDestroy();
    },
  );
  it('stops after five attempts despite cron/status polling and resets only after a stable session', () => {
    const policy = new ZaloRecoveryPolicy();
    for (let i = 0; i < 5; i++) {
      expect(policy.canAttempt(i * 121_000)).toBe(true);
      policy.begin(i * 121_000);
    }
    expect(policy.canAttempt(999_999)).toBe(false);
    policy.connected(1_000_000);
    expect(policy.canAttempt(1_060_001)).toBe(true);
    policy.begin(1_060_001);
    expect(policy.attempts).toBe(1);
  });
  it('classifies known login rejection, never guesses invalid cookies from arbitrary errors', () => {
    expect(
      requiresZaloAuthentication(
        Object.assign(new Error('Đăng nhập thất bại'), { name: 'ZcaApiError' }),
      ),
    ).toBe(true);
    expect(
      requiresZaloAuthentication(new Error('network cookie request failed')),
    ).toBe(false);
  });
  it('caps repeated network failures, coalesces concurrent status polls and cancels timers', async () => {
    const h = harness(
      jest.fn().mockRejectedValue(new Error('network unavailable')),
    );
    await Promise.all([
      h.connector.getConnectionStatus(h.context),
      h.connector.getConnectionStatus(h.context),
    ]);
    expect(h.login).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(200_000);
    expect(h.login).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 10; i++)
      await h.connector.getConnectionStatus(h.context);
    expect(h.login).toHaveBeenCalledTimes(5);
    h.connector.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });
  it('requires QR once credentials are rejected, even after repeated polls', async () => {
    const h = harness(jest.fn().mockRejectedValue({ status: 401 }));
    expect(await h.connector.getConnectionStatus(h.context)).toMatchObject({
      state: 'AUTH_REQUIRED',
    });
    await jest.advanceTimersByTimeAsync(200_000);
    await h.connector.getConnectionStatus(h.context);
    expect(h.login).toHaveBeenCalledTimes(1);
    h.connector.onModuleDestroy();
  });
  it('times out a hung login and discards a late provider result', async () => {
    let resolve!: (value: API) => void;
    const h = harness(
      jest.fn(
        () =>
          new Promise<API>((r) => {
            resolve = r;
          }),
      ),
    );
    const pending = h.connector.getConnectionStatus(h.context);
    await jest.advanceTimersByTimeAsync(20_001);
    expect(await pending).toMatchObject({ state: 'ERROR' });
    await h.connector.disconnect(h.context);
    const late = api();
    resolve(late.api);
    await jest.advanceTimersByTimeAsync(0);
    expect(late.listener.start).not.toHaveBeenCalled();
    expect(late.listener.stop).toHaveBeenCalled();
    h.connector.onModuleDestroy();
  });
  it('restores two independent nicks and rejects events from a replaced listener', async () => {
    const first = api(),
      second = api('nick-b'),
      replacement = api();
    const h = harness(
      jest
        .fn()
        .mockResolvedValueOnce(first.api)
        .mockResolvedValueOnce(second.api)
        .mockResolvedValueOnce(replacement.api),
    );
    await h.connector.getConnectionStatus(h.context);
    const other = {
      ...h.context,
      connectionId: '22222222-2222-4222-8222-222222222222',
    };
    await h.connector.getConnectionStatus(other);
    expect(first.listener.start).toHaveBeenCalledTimes(1);
    expect(second.listener.start).toHaveBeenCalledTimes(1);
    const received = jest.fn();
    h.connector.onMessage(received);
    first.listener.emit('closed');
    await h.connector.getConnectionStatus(h.context);
    await jest.advanceTimersByTimeAsync(3_001);
    expect(h.login).toHaveBeenCalledTimes(3);
    first.listener.emit('message', {
      data: { msgId: 'stale' },
      threadId: 'peer',
    });
    expect(received).not.toHaveBeenCalled();
    expect(second.listener.stop).not.toHaveBeenCalled();
    h.connector.onModuleDestroy();
  });
  it('does not resurrect a session cancelled while login is pending', async () => {
    let resolve!: (value: API) => void;
    const h = harness(
      jest.fn(
        () =>
          new Promise<API>((r) => {
            resolve = r;
          }),
      ),
    );
    const pending = h.connector.getConnectionStatus(h.context);
    await jest.advanceTimersByTimeAsync(0);
    await h.connector.disconnect(h.context);
    const late = api();
    resolve(late.api);
    await pending;
    expect(h.manager.getStatus(id)).toBeNull();
    expect(late.listener.start).not.toHaveBeenCalled();
    expect(late.listener.stop).toHaveBeenCalled();
    h.connector.onModuleDestroy();
  });
});
