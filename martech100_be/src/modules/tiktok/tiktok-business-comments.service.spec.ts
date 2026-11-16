import { TikTokBusinessCommentsService } from './tiktok-business-comments.service';

describe('TikTok Business comment sync', () => {
  let prisma: any;
  let api: any;
  let comments: any;
  let service: TikTokBusinessCommentsService;

  beforeEach(() => {
    prisma = {
      tikTokAccount: { findUnique: jest.fn().mockResolvedValue({ id: 'account-a' }) },
      tikTokBusinessCredential: {
        findUnique: jest.fn().mockResolvedValue({
          accountId: 'account-a', businessOpenId: 'business-a', accessToken: 'encrypted-access',
          refreshToken: 'encrypted-refresh', accessExpiresAt: new Date(Date.now() + 3_600_000),
        }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tikTokVideo: {
        findMany: jest.fn().mockResolvedValue([{ videoId: 'video-a' }]),
        findUnique: jest.fn().mockResolvedValue({ id: 'video-row-a' }),
      },
      tikTokComment: {
        findUnique: jest.fn().mockResolvedValue({ providerCommentId: 'root' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    api = {
      comments: jest.fn().mockResolvedValueOnce({
        comments: [{ comment_id: 'root', video_id: 'video-a', text: 'Bình luận', replies: 2,
          reply_list: [{ comment_id: 'reply-1', video_id: 'video-a', text: 'Trả lời', parent_comment_id: 'root' }] }],
        cursor: 30, hasMore: true,
      }).mockResolvedValueOnce({ comments: [{ comment_id: 'root', video_id: 'video-a', text: 'Bình luận' }], hasMore: false }),
      replies: jest.fn().mockResolvedValue({
        comments: [{ comment_id: 'reply-2', video_id: 'video-a', text: 'Trả lời 2' }], hasMore: false,
      }),
      reply: jest.fn().mockResolvedValue({
        comment_id: 'reply-new', video_id: 'video-a', parent_comment_id: 'root', text: 'Cảm ơn bạn',
        display_name: 'Account owner', create_time: '1791244800', status: 'PUBLIC',
      }),
      refresh: jest.fn(),
    };
    comments = { import: jest.fn().mockImplementation(async (_openId, _videoId, rows) => ({ imported: rows.length })) };
    const encryption: any = { decrypt: jest.fn((value) => value.replace('encrypted-', '')), encrypt: jest.fn((value) => `encrypted-${value}`) };
    const config: any = { get: jest.fn().mockReturnValue(5) };
    service = new TikTokBusinessCommentsService(prisma, api, encryption, comments, config);
  });

  it('paginates comments and replies, stores under the selected account/video, and reports completion', async () => {
    const result = await service.syncAccount('open-a');
    expect(result).toEqual({ syncedVideos: 1, imported: 4, truncated: false });
    expect(api.comments).toHaveBeenNthCalledWith(1, 'access', 'business-a', 'video-a', 0);
    expect(api.comments).toHaveBeenNthCalledWith(2, 'access', 'business-a', 'video-a', 30);
    expect(api.replies).toHaveBeenCalledWith('access', 'business-a', 'video-a', 'root', 0);
    expect(comments.import).toHaveBeenCalledWith('open-a', 'video-a', expect.arrayContaining([
      expect.objectContaining({ commentId: 'root' }),
      expect.objectContaining({ commentId: 'reply-1', parentCommentId: 'root' }),
      expect.objectContaining({ commentId: 'reply-2', parentCommentId: 'root' }),
    ]));
    expect(prisma.tikTokBusinessCredential.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lastSyncStatus: 'SUCCESS' }),
    }));
  });

  it('refreshes expiring token separately from Login Kit and preserves encrypted credentials', async () => {
    prisma.tikTokBusinessCredential.findUnique.mockResolvedValue({
      accountId: 'account-a', businessOpenId: 'business-a', accessToken: 'encrypted-access',
      refreshToken: 'encrypted-refresh', accessExpiresAt: new Date(0),
    });
    api.refresh.mockResolvedValue({ open_id: 'business-a', access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 86_400 });
    await service.syncAccount('open-a');
    expect(api.refresh).toHaveBeenCalledWith('refresh');
    expect(prisma.tikTokBusinessCredential.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ accessToken: 'encrypted-new-access', refreshToken: 'encrypted-new-refresh' }),
    }));
  });

  it('does not import comments assigned to another video and records a separate failure', async () => {
    api.comments.mockReset().mockResolvedValue({
      comments: [{ comment_id: 'wrong', video_id: 'video-b', text: 'Other account' }], hasMore: false,
    });
    await expect(service.syncAccount('open-a')).rejects.toThrow();
    expect(comments.import).not.toHaveBeenCalled();
    expect(prisma.tikTokBusinessCredential.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lastSyncStatus: 'FAILED' }),
    }));
  });

  it('replies with the Business token and persists the provider response', async () => {
    const result = await service.reply('open-a', 'video-a', 'root', 'Cảm ơn bạn');
    expect(api.reply).toHaveBeenCalledWith('access', 'business-a', 'video-a', 'root', 'Cảm ơn bạn');
    expect(comments.import).toHaveBeenCalledWith('open-a', 'video-a', [expect.objectContaining({
      commentId: 'reply-new', parentCommentId: 'root', text: 'Cảm ơn bạn',
    })]);
    expect(prisma.tikTokComment.updateMany).toHaveBeenCalledWith({
      where: { videoId: 'video-row-a', providerCommentId: 'root' },
      data: { replyCount: { increment: 1 } },
    });
    expect(result).toEqual(expect.objectContaining({ sent: true, comment: expect.objectContaining({ commentId: 'reply-new' }) }));
  });
});
