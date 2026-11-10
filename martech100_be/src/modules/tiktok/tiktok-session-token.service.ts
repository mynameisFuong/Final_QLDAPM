import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TikTokManualTokenService } from './tiktok-manual-token.service';

export type TikTokSessionToken = {
  value: string;
  source: 'session-worker' | 'manual' | 'environment';
  expiresAt: string | null;
};

type WorkerSessionResponse = {
  status?: unknown;
  msToken?: unknown;
  expiresAt?: unknown;
};

@Injectable()
export class TikTokSessionTokenService {
  private cached: { token: TikTokSessionToken; validUntil: number } | null =
    null;
  private pending: Promise<TikTokSessionToken | null> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly manualToken: TikTokManualTokenService,
  ) {}

  status() {
    return {
      workerConfigured: Boolean(this.workerUrl() && this.workerApiKey()),
      staticFallbackConfigured: Boolean(this.staticToken()),
    };
  }

  async token(options: { forceRefresh?: boolean } = {}) {
    if (
      !options.forceRefresh &&
      this.cached &&
      this.cached.validUntil > Date.now()
    )
      return this.cached.token;
    if (this.pending) return this.pending;
    this.pending = this.resolveToken().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  invalidate() {
    this.cached = null;
  }

  async reportFailure(source: TikTokSessionToken['source'] | undefined) {
    this.invalidate();
    if (source === 'manual') {
      await this.manualToken.markFailed();
      return;
    }
    if (source !== 'session-worker') return;
    const baseUrl = this.workerUrl();
    const apiKey = this.workerApiKey();
    if (!baseUrl || !apiKey) return;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.get<number>('tiktok.sessionWorkerTimeoutMs') ?? 10_000,
    );
    try {
      await fetch(new URL('/v1/reject', baseUrl), {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        redirect: 'error',
        signal: controller.signal,
      });
    } catch {
      // Crawling already has the useful error. Token renewal is best effort.
    } finally {
      clearTimeout(timeout);
    }
  }

  private async resolveToken(): Promise<TikTokSessionToken | null> {
    const worker = await this.workerToken();
    if (worker) {
      this.cache(worker);
      return worker;
    }
    const manual = await this.manualToken.token().catch(() => null);
    if (manual && this.validToken(manual)) {
      const token: TikTokSessionToken = {
        value: manual,
        source: 'manual',
        expiresAt: null,
      };
      this.cache(token);
      return token;
    }
    const fallback = this.staticToken();
    if (!fallback) return null;
    const token: TikTokSessionToken = {
      value: fallback,
      source: 'environment',
      expiresAt: null,
    };
    this.cache(token);
    return token;
  }

  private async workerToken(): Promise<TikTokSessionToken | null> {
    const baseUrl = this.workerUrl();
    const apiKey = this.workerApiKey();
    if (!baseUrl || !apiKey) return null;
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.get<number>('tiktok.sessionWorkerTimeoutMs') ?? 10_000,
    );
    try {
      const response = await fetch(new URL('/v1/session', baseUrl), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const body = (await response.json()) as WorkerSessionResponse;
      const value = typeof body.msToken === 'string' ? body.msToken.trim() : '';
      if (body.status !== 'healthy' || !this.validToken(value)) return null;
      return {
        value,
        source: 'session-worker',
        expiresAt:
          typeof body.expiresAt === 'string' && body.expiresAt
            ? body.expiresAt
            : null,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private cache(token: TikTokSessionToken) {
    const ttl =
      this.config.get<number>('tiktok.sessionWorkerCacheTtlMs') ?? 60_000;
    let validUntil = Date.now() + ttl;
    if (token.expiresAt) {
      const expiry = Date.parse(token.expiresAt);
      if (Number.isFinite(expiry))
        validUntil = Math.min(validUntil, expiry - 60_000);
    }
    this.cached = {
      token,
      validUntil: Math.max(Date.now() + 1_000, validUntil),
    };
  }

  private workerUrl() {
    return this.config.get<string>('tiktok.sessionWorkerUrl')?.trim() || '';
  }

  private workerApiKey() {
    return this.config.get<string>('tiktok.sessionWorkerApiKey')?.trim() || '';
  }

  private staticToken() {
    return this.config.get<string>('tiktok.msToken')?.trim() || '';
  }

  private validToken(value: string) {
    return value.length >= 16 && value.length <= 4096 && !/\s/.test(value);
  }

  async configurationStatus() {
    const [manual, selected] = await Promise.all([
      this.manualToken.status(),
      this.token(),
    ]);
    return {
      ...this.status(),
      manual,
      activeSource: selected?.source ?? null,
    };
  }

  async saveManualToken(value: string, userId: string) {
    await this.manualToken.save(value, userId);
    this.invalidate();
    return this.configurationStatus();
  }

  async removeManualToken() {
    await this.manualToken.remove();
    this.invalidate();
    return this.configurationStatus();
  }
}
