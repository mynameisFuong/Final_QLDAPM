import {
  ZALO_RECONNECT_GRACE_MS,
  ZALO_USABLE_STATUSES,
  isZaloStatusReconnecting,
  isZaloStatusUsable,
} from './zalo-connection-status';

describe('zalo connection status', () => {
  it('counts RECONNECTING as usable, because a relogin is not an error', () => {
    expect(isZaloStatusUsable('RECONNECTING')).toBe(true);
    expect(isZaloStatusUsable('CONNECTED')).toBe(true);
    expect(ZALO_USABLE_STATUSES).toContain('RECONNECTING');
  });

  it('counts every state that needs the user, or never resolves, as unusable', () => {
    for (const status of [
      'EXPIRED',
      'ERROR',
      'AUTH_REQUIRED',
      'DISCONNECTED',
      'CONNECTING',
      'WAITING_FOR_QR_SCAN',
    ])
      expect(isZaloStatusUsable(status)).toBe(false);
  });

  it('tolerates a missing or lower-cased status the way API payloads carry it', () => {
    expect(isZaloStatusUsable('reconnecting')).toBe(true);
    expect(isZaloStatusUsable(null)).toBe(false);
    expect(isZaloStatusUsable(undefined)).toBe(false);
  });

  it('singles out the one state a caller should wait on rather than fail', () => {
    expect(isZaloStatusReconnecting('RECONNECTING')).toBe(true);
    expect(isZaloStatusReconnecting('CONNECTED')).toBe(false);
    expect(ZALO_RECONNECT_GRACE_MS).toBeGreaterThan(0);
  });
});
