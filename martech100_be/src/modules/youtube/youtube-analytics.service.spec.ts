import { YouTubeAnalyticsService } from './youtube-analytics.service';
import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeOAuthService } from './youtube-oauth.service';

describe('YouTubeAnalyticsService', () => {
  const connection = jest.fn();
  const accessToken = jest.fn();
  const findMany = jest.fn();
  const upsert = jest.fn();
  const service = new YouTubeAnalyticsService(
    {
      youTubeConnection: { findUnique: connection },
      youTubeChannelAnalyticsDaily: { findMany, upsert },
    } as unknown as PrismaService,
    { accessTokenForChannel: accessToken } as unknown as YouTubeOAuthService,
  );

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'performance',
      ],
    });
    jest.setSystemTime(new Date('2026-10-07T12:00:00Z'));
    findMany.mockResolvedValue([]);
    upsert.mockResolvedValue({});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    connection.mockReset();
    accessToken.mockReset();
    findMany.mockReset().mockResolvedValue([]);
    upsert.mockReset().mockResolvedValue({});
  });

  it('asks an existing connection to grant the new read scopes', async () => {
    connection.mockResolvedValue({
      scopes: 'https://www.googleapis.com/auth/youtube.upload',
      revokedAt: null,
    });
    await expect(service.getReport('user', 'channel', '28')).resolves.toEqual({
      status: 'needs_reconnect',
      days: 28,
    });
    expect(accessToken).not.toHaveBeenCalled();
  });

  it('returns a clear status when the Analytics API is denied or disabled', async () => {
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    accessToken.mockResolvedValue('token');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [{ id: 'channel' }] }),
      } as Response)
      .mockResolvedValueOnce({ ok: false, status: 403 } as Response);
    await expect(service.syncReport('user', 'channel', 7)).resolves.toEqual({
      status: 'api_not_enabled_or_denied',
      days: 7,
    });
  });

  it('keeps newer views when other metrics are only available through an earlier day', async () => {
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    accessToken.mockResolvedValue('token');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [{ id: 'channel' }] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          columnHeaders: ['day', 'views'].map((name) => ({ name })),
          rows: [
            ['2026-10-01', 12],
            ['2026-10-05', 30],
          ],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          columnHeaders: [
            'day',
            'estimatedMinutesWatched',
            'averageViewDuration',
            'subscribersGained',
            'subscribersLost',
            'likes',
            'dislikes',
            'comments',
            'shares',
          ].map((name) => ({ name })),
          rows: [['2026-10-01', 42, 30, 2, 1, 3, 1, 4, 5]],
        }),
      } as Response);
    const result = await service.syncReport('user', 'channel', 28);
    expect(result.status).toBe('ready');
    expect(upsert).toHaveBeenCalledTimes(3);
    expect(upsert.mock.calls[1][0].create).toMatchObject({
      channelId: 'channel',
      views: 30n,
    });
    expect(upsert.mock.calls[2][0].create).toMatchObject({
      channelId: 'channel',
      likes: 3n,
      comments: 4n,
    });
    const requests = (global.fetch as jest.Mock).mock.calls;
    expect(String(requests[1][0])).toContain('metrics=views');
    expect(String(requests[2][0])).not.toContain('metrics=views%2C');
  });

  it('shows available views without inventing zeros when the other metrics request fails', async () => {
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    accessToken.mockResolvedValue('token');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [{ id: 'channel' }] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          columnHeaders: [{ name: 'day' }, { name: 'views' }],
          rows: [['2026-10-05', 30]],
        }),
      } as Response)
      .mockResolvedValueOnce({ ok: false, status: 500 } as Response);
    const result = await service.syncReport('user', 'channel', 28);
    expect(result.status).toBe('ready');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0][0].create.views).toBe(30n);
  });

  it('reads saved snapshots without calling Google and keeps missing days distinct from zero', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    findMany.mockResolvedValue([
      {
        day: new Date('2026-10-05'),
        views: 30n,
        viewsSyncedAt: new Date('2026-10-07'),
        detailsSyncedAt: null,
        estimatedMinutesWatched: null,
        averageViewDuration: null,
        subscribersGained: null,
        subscribersLost: null,
        likes: null,
        dislikes: null,
        comments: null,
        shares: null,
      },
    ]);
    const result = await service.getReport('user', 'channel', '28');
    expect(result.totals).toEqual({ views: 30 });
    expect(result.lastAvailableDay).toBe('2026-10-05');
    expect(result.metricsLastAvailableDay).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reads all saved daily snapshots when the range is all', async () => {
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    findMany.mockResolvedValue([
      {
        day: new Date('2020-01-01'),
        views: 2n,
        viewsSyncedAt: new Date('2020-01-03'),
        detailsSyncedAt: null,
      },
    ]);
    const result = await service.getReport('user', 'channel', 'all');
    expect(result.days).toBe('all');
    expect(result.startDate).toBe('2020-01-01');
    expect(findMany.mock.calls[0][0].where.day.gte).toBeUndefined();
  });

  it('starts all-history sync at the YouTube channel creation date', async () => {
    connection.mockResolvedValue({
      scopes:
        'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly',
      revokedAt: null,
    });
    accessToken.mockResolvedValue('token');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            { id: 'channel', snippet: { publishedAt: '2020-01-01T00:00:00Z' } },
          ],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          columnHeaders: [{ name: 'day' }, { name: 'views' }],
          rows: [],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          columnHeaders: [
            'day',
            ...[
              'estimatedMinutesWatched',
              'averageViewDuration',
              'subscribersGained',
              'subscribersLost',
              'likes',
              'dislikes',
              'comments',
              'shares',
            ],
          ].map((name) => ({ name })),
          rows: [],
        }),
      } as Response);
    await service.syncReport('user', 'channel', 'all');
    const requests = (global.fetch as jest.Mock).mock.calls;
    expect(String(requests[1][0])).toContain('startDate=2020-01-01');
    expect(String(requests[1][0])).toContain('maxResults=10000');
  });
});
