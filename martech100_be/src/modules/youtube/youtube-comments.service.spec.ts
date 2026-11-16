import { YouTubeCommentsService } from './youtube-comments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { YouTubeCommentReceivedWebhookEvent } from '../webhook-apps/events/youtube-comment-received.webhook-event';
import { YouTubeCommentRepliedWebhookEvent } from '../webhook-apps/events/youtube-comment-replied.webhook-event';

describe('YouTubeCommentsService', () => {
  const connection = jest.fn();
  const video = jest.fn();
  const token = jest.fn();
  const emit = jest.fn().mockResolvedValue(undefined);
  const repliedEmit = jest.fn().mockResolvedValue(undefined);
  const service = new YouTubeCommentsService(
    { youTubeConnection: { findUnique: connection }, youTubeVideo: { findFirst: video } } as unknown as PrismaService,
    { accessTokenForChannel: token } as unknown as YouTubeOAuthService,
    { emit, hasSubscribers: jest.fn() } as unknown as YouTubeCommentReceivedWebhookEvent,
    { emit: repliedEmit } as unknown as YouTubeCommentRepliedWebhookEvent,
  );

  beforeEach(() => {
    connection.mockReset(); video.mockReset(); token.mockReset(); emit.mockClear(); repliedEmit.mockClear(); jest.restoreAllMocks();
    connection.mockResolvedValue({ scopes: 'https://www.googleapis.com/auth/youtube.force-ssl', revokedAt: null });
    video.mockResolvedValue({ id: 'video' });
    token.mockResolvedValue('token');
  });

  it('rejects a video outside the selected channel before calling Google', async () => {
    video.mockResolvedValue(null);
    const fetchSpy = jest.spyOn(global, 'fetch');
    await expect(service.list('user', 'channel', 'other')).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requires the comment write scope', async () => {
    connection.mockResolvedValue({ scopes: 'https://www.googleapis.com/auth/youtube.readonly', revokedAt: null });
    await expect(service.reply('user', 'channel', 'video', 'parent', 'hello')).rejects.toThrow();
    expect(token).not.toHaveBeenCalled();
  });

  it('does not post when the parent comment belongs to another channel', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ id: 'channel' }] }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ id: 'parent', snippet: { channelId: 'other' } }] }) } as Response);
    await expect(service.reply('user', 'channel', 'video', 'parent', 'hello')).rejects.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('posts a reply with the verified top-level parent ID without expecting videoId on a comment', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ id: 'channel' }] }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [{ id: 'parent', snippet: { channelId: 'channel' } }] }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'reply' }) } as Response);
    await expect(service.reply('user', 'channel', 'video', 'parent', ' hello ')).resolves.toMatchObject({ id: 'reply' });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(JSON.parse((fetchSpy.mock.calls[2][1] as RequestInit).body as string)).toMatchObject({ snippet: { parentId: 'parent', textOriginal: 'hello' } });
    expect(repliedEmit).toHaveBeenCalledWith('user', expect.objectContaining({
      channelId: 'channel', videoId: 'video', parentCommentId: 'parent', replyId: 'reply', text: 'hello',
    }));
  });

  it('baselines existing comments, then emits each newly observed comment only once', async () => {
    const watch = { findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ videoId: 'video', commentCount: 1n }), update: jest.fn() };
    const observed = { createMany: jest.fn(), create: jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(
      new (await import('@prisma/client')).Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: '5.22.0' }),
    ) };
    const testService = new YouTubeCommentsService(
      { youTubeCommentWatch: watch, youTubeObservedComment: observed,
        $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({ youTubeObservedComment: observed, youTubeCommentWatch: { create: jest.fn() } }),
      } as unknown as PrismaService,
      { accessTokenForChannel: token } as unknown as YouTubeOAuthService,
      { emit } as unknown as YouTubeCommentReceivedWebhookEvent,
      { emit: repliedEmit } as unknown as YouTubeCommentRepliedWebhookEvent,
    );
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      items: [{ snippet: { topLevelComment: { id: 'comment-1', snippet: { textOriginal: 'Hello', authorDisplayName: 'Viewer' } } } }],
    }), { status: 200 }));

    await testService.observeLatest('user', 'channel', 'video', 'token', 1n);
    expect(observed.createMany).toHaveBeenCalledWith({ data: [{ id: 'comment-1', videoId: 'video' }], skipDuplicates: true });
    expect(emit).not.toHaveBeenCalled();

    await testService.observeLatest('user', 'channel', 'video', 'token', 2n);
    await testService.observeLatest('user', 'channel', 'video', 'token', 2n);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('user', expect.objectContaining({ commentId: 'comment-1', videoId: 'video' }));
    expect(watch.update).toHaveBeenCalledTimes(2);
  });
});
