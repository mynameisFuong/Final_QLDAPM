import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { YouTubeService } from './youtube.service';
import { YouTubeVideoDiscoveredWebhookEvent } from '../webhook-apps/events/youtube-video-discovered.webhook-event';
import { YouTubeCommentsService } from './youtube-comments.service';
import { YouTubeChannelSyncedWebhookEvent } from '../webhook-apps/events/youtube-channel-synced.webhook-event';

describe('YouTube dashboard data', () => {
  const prisma = {
    youTubeChannel: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    youTubeVideo: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    youTubeConnection: { count: jest.fn(), findMany: jest.fn() },
    youTubeCommentWatch: { createMany: jest.fn() },
  };
  const oauth = { accessTokenForChannel: jest.fn() };
  const videoDiscoveredWebhook = { emit: jest.fn(), hasSubscribers: jest.fn() };
  const comments = { hasWebhookSubscribers: jest.fn(), observeLatest: jest.fn() };
  const channelSyncedWebhook = { emit: jest.fn().mockResolvedValue(undefined) };
  const service = new YouTubeService(
    prisma as unknown as PrismaService,
    oauth as unknown as YouTubeOAuthService,
    videoDiscoveredWebhook as unknown as YouTubeVideoDiscoveredWebhookEvent,
    comments as unknown as YouTubeCommentsService,
    channelSyncedWebhook as unknown as YouTubeChannelSyncedWebhookEvent,
  );

  afterEach(() => jest.clearAllMocks());

  it('separates public YouTube count from videos stored in the system', async () => {
    prisma.youTubeChannel.findMany.mockResolvedValue([{
      id: 'channel',
      title: 'Test',
      description: null,
      thumbnailUrl: null,
      handle: null,
      subscriberCount: null,
      viewCount: 0n,
      videoCount: 1n,
      lastSyncedAt: null,
      backfillComplete: true,
      _count: { videos: 2 },
      connections: [{ id: 'connection' }],
    }]);
    prisma.youTubeChannel.count.mockResolvedValue(1);
    prisma.youTubeConnection.count.mockResolvedValue(1);
    prisma.youTubeVideo.count.mockResolvedValue(2);
    const result = await service.listChannels('user');
    expect(result.summary).toEqual({ channelTotal: 1, connectedChannelTotal: 1, storedVideoTotal: 2 });
    expect(result.channels[0]).toMatchObject({
      videoCount: '1',
      storedVideoCount: 2,
      subscribers: null,
      views: '0',
    });
  });

  it('reports system totals independently of the current channel page', async () => {
    prisma.youTubeChannel.findMany.mockResolvedValue([]);
    prisma.youTubeChannel.count.mockResolvedValue(120);
    prisma.youTubeConnection.count.mockResolvedValue(75);
    prisma.youTubeVideo.count.mockResolvedValue(3000);
    const result = await service.listChannels('user', '2');
    expect(result.channels).toEqual([]);
    expect(result.summary).toEqual({ channelTotal: 120, connectedChannelTotal: 75, storedVideoTotal: 3000 });
    expect(prisma.youTubeConnection.count).toHaveBeenCalledWith({ where: { userId: 'user', revokedAt: null } });
  });

  it('does not turn missing video metrics into measured zeroes', async () => {
    prisma.youTubeChannel.findUnique.mockResolvedValue({ id: 'channel' });
    prisma.youTubeVideo.findMany.mockResolvedValue([{
      id: 'video',
      title: 'Upload',
      thumbnailUrl: null,
      publishedAt: null,
      duration: null,
      viewCount: null,
      likeCount: null,
      dislikeCount: null,
      commentCount: null,
      contentType: 'UNKNOWN',
      channel: { title: 'Kênh thử nghiệm' },
    }]);
    prisma.youTubeVideo.count.mockResolvedValue(1);
    const result = await service.listVideos('channel');
    expect(result.videos[0]).toMatchObject({ views: null, likes: null, dislikes: null, comments: null });
  });

  it('shows private dislike counts only to a user connected to the channel', async () => {
    prisma.youTubeChannel.findUnique.mockResolvedValue({ id: 'channel' });
    prisma.youTubeVideo.findMany.mockResolvedValue([{
      id: 'video', channelId: 'channel', channel: { title: 'Test' },
      title: 'Video', thumbnailUrl: null, publishedAt: null, duration: null,
      viewCount: 10n, likeCount: 3n, dislikeCount: 2n, commentCount: 0n,
      contentType: 'VIDEO',
    }]);
    prisma.youTubeVideo.count.mockResolvedValue(1);
    prisma.youTubeConnection.findMany.mockResolvedValue([{ channelId: 'channel' }]);

    expect((await service.listVideos('channel', '1', undefined, undefined, undefined, 'owner')).videos[0].dislikes).toBe('2');
    prisma.youTubeConnection.findMany.mockResolvedValue([]);
    expect((await service.listVideos('channel', '1', undefined, undefined, undefined, 'other')).videos[0].dislikes).toBeNull();
  });

  it('applies content type, channel, search and sorting before pagination', async () => {
    prisma.youTubeVideo.findMany.mockResolvedValue([]);
    prisma.youTubeVideo.count.mockResolvedValue(0);
    await service.listVideos(undefined, '2', 'shorts', 'views', 'demo');
    expect(prisma.youTubeVideo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { available: true, contentType: 'SHORTS', title: { contains: 'demo' } },
      orderBy: [{ viewCount: 'desc' }, { id: 'desc' }],
      skip: 24,
      take: 24,
    }));
  });

  it('ranks channel views from available stored video totals', async () => {
    prisma.youTubeVideo.findMany.mockResolvedValue([]);
    prisma.youTubeVideo.groupBy.mockResolvedValue([
      { channelId: 'data', _sum: { viewCount: 28n } },
      { channelId: 'ai', _sum: { viewCount: 13n } },
    ]);
    prisma.youTubeChannel.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'ai', title: 'AI', thumbnailUrl: null, handle: null, videoCount: 2n, viewCount: 0n, subscriberCount: 0n },
        { id: 'data', title: 'Data', thumbnailUrl: null, handle: null, videoCount: 4n, viewCount: 0n, subscriberCount: 2n },
      ]);
    const result = await service.overviewActivity();
    expect(result.topChannels.views.map((channel) => ({ id: channel.id, views: channel.views }))).toEqual([
      { id: 'data', views: '28' },
      { id: 'ai', views: '13' },
    ]);
    expect(prisma.youTubeVideo.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { available: true, viewCount: { not: null } },
      _sum: { viewCount: true },
    }));
  });

  it('retains but hides a cached video missing from an authorized YouTube check', async () => {
    prisma.youTubeChannel.findUnique.mockResolvedValue({
      id: 'channel', backfillComplete: true, backfillPageToken: null,
    });
    prisma.youTubeVideo.findMany.mockResolvedValue([{ id: 'removed' }]);
    oauth.accessTokenForChannel.mockResolvedValue('owner-token');
    const request = jest.spyOn(service as never, 'request' as never)
      .mockResolvedValueOnce({ items: [{ id: 'channel', contentDetails: { relatedPlaylists: { uploads: 'playlist' } } }] } as never)
      .mockResolvedValueOnce({ items: [] } as never)
      .mockResolvedValueOnce({ items: [] } as never);
    const result = await service.syncChannel('channel', 'user');
    expect(result.unavailable).toBe(1);
    expect(channelSyncedWebhook.emit).toHaveBeenCalledWith('user', {
      channelId: 'channel', synced: 0, unavailable: 1, backfillComplete: true,
    });
    expect(prisma.youTubeVideo.update).toHaveBeenCalledWith({
      where: { id: 'removed' },
      data: expect.objectContaining({ available: false }),
    });
    request.mockRestore();
  });

  it('keeps a successful sync successful when its webhook receiver fails', async () => {
    prisma.youTubeChannel.findUnique.mockResolvedValue({ id: 'channel', backfillComplete: true, backfillPageToken: null });
    prisma.youTubeVideo.findMany.mockResolvedValue([]);
    oauth.accessTokenForChannel.mockResolvedValue('owner-token');
    channelSyncedWebhook.emit.mockRejectedValueOnce(new Error('receiver offline'));
    const request = jest.spyOn(service as never, 'request' as never)
      .mockResolvedValueOnce({ items: [{ id: 'channel', contentDetails: { relatedPlaylists: { uploads: 'playlist' } } }] } as never)
      .mockResolvedValueOnce({ items: [] } as never);

    await expect(service.syncChannel('channel', 'user')).resolves.toMatchObject({ synced: 0, backfillComplete: true });
    request.mockRestore();
  });

  it('emits a discovered event only after storing a new video on an already backfilled channel', async () => {
    prisma.youTubeChannel.findUnique.mockResolvedValue({
      id: 'channel', backfillComplete: true, backfillPageToken: null,
    });
    prisma.youTubeVideo.findUnique.mockResolvedValue(null);
    prisma.youTubeVideo.create.mockResolvedValue({ id: 'new-video' });
    prisma.youTubeVideo.findMany.mockResolvedValue([]);
    oauth.accessTokenForChannel.mockResolvedValue('owner-token');
    comments.hasWebhookSubscribers.mockResolvedValue(false);
    videoDiscoveredWebhook.emit.mockResolvedValue(undefined);
    videoDiscoveredWebhook.hasSubscribers.mockResolvedValue(true);
    const request = jest.spyOn(service as never, 'request' as never)
      .mockResolvedValueOnce({ items: [{ id: 'channel', contentDetails: { relatedPlaylists: { uploads: 'playlist' } } }] } as never)
      .mockResolvedValueOnce({ items: [{ contentDetails: { videoId: 'new-video' } }] } as never)
      .mockResolvedValueOnce({ items: [{ id: 'new-video', snippet: { channelId: 'channel', title: 'New upload' }, statistics: { commentCount: '0' } }] } as never);

    await service.syncChannel('channel', 'user');

    expect(prisma.youTubeVideo.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ id: 'new-video', channelId: 'channel' }),
    }));
    expect(videoDiscoveredWebhook.emit).toHaveBeenCalledWith('user', expect.objectContaining({
      channelId: 'channel', videoId: 'new-video', title: 'New upload',
    }));
    request.mockRestore();
  });
});
