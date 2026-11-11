/** One bounded recovery budget per session; polling cannot bypass it. */
export class ZaloRecoveryPolicy {
  attempts = 0;
  nextAttemptAt = 0;
  connectedAt = 0;
  authRequired = false;
  readonly maxAttempts = 5;

  canAttempt(now = Date.now()): boolean {
    if (this.connectedAt && now - this.connectedAt >= 60_000) this.attempts = 0;
    this.connectedAt = 0;
    return (
      !this.authRequired &&
      this.attempts < this.maxAttempts &&
      now >= this.nextAttemptAt
    );
  }

  begin(now = Date.now()): void {
    this.attempts += 1;
    // Jitter spreads accounts after a shared network outage.
    this.nextAttemptAt =
      now +
      Math.min(120_000, 2_000 * 2 ** (this.attempts - 1)) +
      Math.floor(Math.random() * 1_000);
  }

  connected(now = Date.now()): void {
    if (!this.connectedAt) this.connectedAt = now;
  }
}

/** SDK login rejection is distinct from fetch/network/server-info failures. */
export function requiresZaloAuthentication(error: unknown): boolean {
  const e = error as { name?: string; message?: string; status?: number };
  return (
    e?.status === 401 ||
    e?.status === 403 ||
    (e?.name === 'ZcaApiError' && e.message === 'Đăng nhập thất bại')
  );
}
