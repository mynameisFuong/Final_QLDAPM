import { ConfigService } from '@nestjs/config';
import { TikTokSessionTokenService } from './tiktok-session-token.service';

describe('TikTokSessionTokenService', () => {
  const config = (values: Record<string, unknown>) =>
    ({ get: (key: string) => values[key] }) as ConfigService;
  const manual = (value: string | null = null) => ({
    token: jest.fn().mockResolvedValue(value),
    status: jest.fn().mockResolvedValue({
      configured: Boolean(value),
      usable: Boolean(value),
      suffix: value?.slice(-6) ?? null,
      updatedAt: null,
      lastFailedAt: null,
    }),
    save: jest.fn(),
    remove: jest.fn(),
    markFailed: jest.fn(),
  });

  afterEach(() => jest.restoreAllMocks());

  it('prefers and caches a healthy worker token', async () => {
    const request = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'healthy',
          msToken: 'worker-token-that-is-long-enough',
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const service = new TikTokSessionTokenService(
      config({
        'tiktok.sessionWorkerUrl': 'https://worker.example.com',
        'tiktok.sessionWorkerApiKey': 'secret',
        'tiktok.msToken': 'fallback-token-that-is-long-enough',
      }),
      manual() as never,
    );

    await expect(service.token()).resolves.toMatchObject({
      value: 'worker-token-that-is-long-enough',
      source: 'session-worker',
    });
    await service.token();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]).toMatchObject({
      headers: expect.objectContaining({ Authorization: 'Bearer secret' }),
    });
  });

  it('falls back without exposing a failed worker response', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 503 }));
    const service = new TikTokSessionTokenService(
      config({
        'tiktok.sessionWorkerUrl': 'https://worker.example.com',
        'tiktok.sessionWorkerApiKey': 'secret',
        'tiktok.msToken': 'fallback-token-that-is-long-enough',
      }),
      manual() as never,
    );

    await expect(service.token()).resolves.toEqual({
      value: 'fallback-token-that-is-long-enough',
      source: 'environment',
      expiresAt: null,
    });
  });

  it('returns null when neither source is usable', async () => {
    const service = new TikTokSessionTokenService(
      config({}),
      manual() as never,
    );
    await expect(service.token()).resolves.toBeNull();
  });

  it('asks the worker to renew a rejected worker token', async () => {
    const request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 202 }));
    const service = new TikTokSessionTokenService(
      config({
        'tiktok.sessionWorkerUrl': 'https://worker.example.com',
        'tiktok.sessionWorkerApiKey': 'secret',
      }),
      manual() as never,
    );

    await service.reportFailure('session-worker');

    expect(request).toHaveBeenCalledWith(
      new URL('https://worker.example.com/v1/reject'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('uses an encrypted manual token before the environment fallback', async () => {
    const stored = manual('manual-token-that-is-long-enough');
    const service = new TikTokSessionTokenService(
      config({ 'tiktok.msToken': 'environment-token-that-is-long-enough' }),
      stored as never,
    );

    await expect(service.token()).resolves.toMatchObject({
      value: 'manual-token-that-is-long-enough',
      source: 'manual',
    });
  });

  it('marks a rejected manual token unusable', async () => {
    const stored = manual('manual-token-that-is-long-enough');
    const service = new TikTokSessionTokenService(config({}), stored as never);

    await service.reportFailure('manual');

    expect(stored.markFailed).toHaveBeenCalledTimes(1);
  });
});
