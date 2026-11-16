import { createHmac } from 'crypto';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeVideoUploadedWebhookEvent } from './events/youtube-video-uploaded.webhook-event';
import { YouTubeVideoDiscoveredWebhookEvent } from './events/youtube-video-discovered.webhook-event';
import { YouTubeCommentReceivedWebhookEvent } from './events/youtube-comment-received.webhook-event';
import { WEBHOOK_EVENT_TYPES } from './webhook-event-types';

describe('YouTube App webhook delivery', () => {
  const apps = { findMany: jest.fn() };
  const post = jest.fn().mockResolvedValue({ status: 200 });
  const prisma = { webhookApp: apps } as unknown as PrismaService;
  const http = { axiosRef: { post } } as unknown as HttpService;

  beforeEach(() => {
    apps.findMany.mockReset();
    post.mockClear();
    apps.findMany.mockResolvedValue([{
      appId: 'app_test',
      appSecret: 'whsec_test',
      webhooks: [
        { id: 'selected', url: 'https://receiver.example/youtube', events: ['youtube.video.uploaded'] },
        { id: 'other', url: 'https://receiver.example/facebook', events: ['facebook.post.published'] },
      ],
    }]);
  });

  it('exposes all seven YouTube event types to the App UI', () => {
    expect(WEBHOOK_EVENT_TYPES.filter((item) => item.name.startsWith('youtube.')).map((item) => item.name)).toEqual([
      'youtube.video.uploaded', 'youtube.video.discovered', 'youtube.comment.received',
      'youtube.channel.connected', 'youtube.channel.disconnected',
      'youtube.comment.replied', 'youtube.channel.synced',
    ]);
  });

  it('sends only subscribed events with a verifiable HMAC signature', async () => {
    const event = new YouTubeVideoUploadedWebhookEvent(prisma, http);
    expect(await event.hasSubscribers('user')).toBe(true);
    expect(apps.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { OR: [{ userId: 'user' }, { organization: { members: { some: { userId: 'user' } } } }] },
    }));
    await event.emit('user', {
      channelId: 'channel', videoId: 'video', title: 'Demo',
      privacyStatus: 'private', url: 'https://www.youtube.com/watch?v=video',
    });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, options] = post.mock.calls[0] as [string, string, { headers: Record<string, string> }];
    expect(url).toBe('https://receiver.example/youtube');
    expect(JSON.parse(body)).toMatchObject({
      id: expect.stringMatching(/^evt_/),
      appId: 'app_test',
      event: 'youtube.video.uploaded',
      createdAt: expect.any(String),
      data: { videoId: 'video' },
    });
    expect(options.headers['X-Webhook-Signature']).toBe(
      `sha256=${createHmac('sha256', 'whsec_test').update(body).digest('hex')}`,
    );
  });

  it('uses the public app ID of each receiving app', async () => {
    apps.findMany.mockResolvedValue([
      { appId: 'app_first', appSecret: 'first_secret', webhooks: [{ id: 'first', url: 'https://receiver.example/first', events: [] }] },
      { appId: 'app_second', appSecret: 'second_secret', webhooks: [{ id: 'second', url: 'https://receiver.example/second', events: [] }] },
    ]);
    await new YouTubeVideoUploadedWebhookEvent(prisma, http).emit('user', {
      channelId: 'channel', videoId: 'video', title: 'Demo',
      privacyStatus: 'private', url: 'https://www.youtube.com/watch?v=video',
    });

    expect(post).toHaveBeenCalledTimes(2);
    for (const [index, appId, secret] of [[0, 'app_first', 'first_secret'], [1, 'app_second', 'second_secret']] as const) {
      const [, body, options] = post.mock.calls[index] as [string, string, { headers: Record<string, string> }];
      expect(JSON.parse(body).appId).toBe(appId);
      expect(options.headers['X-Webhook-Signature']).toBe(
        `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
      );
    }
  });

  it('does not report subscribers for a different YouTube event', async () => {
    expect(await new YouTubeVideoDiscoveredWebhookEvent(prisma, http).hasSubscribers('user')).toBe(false);
    expect(await new YouTubeCommentReceivedWebhookEvent(prisma, http).hasSubscribers('user')).toBe(false);
  });
});
