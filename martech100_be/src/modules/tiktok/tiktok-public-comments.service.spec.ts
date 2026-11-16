import { TikTokPublicCommentsService } from './tiktok-public-comments.service';

describe('TikTok public comment sync', () => {
  it('imports comments returned by the Python TikTokApi worker', async () => {
    const runner: any = {
      status: jest.fn().mockReturnValue({ enabled: true }),
      comments: jest.fn().mockResolvedValue({
        comments: [
          {
            commentId: 'comment-1',
            text: 'Xin chào',
            username: 'viewer',
            likes: 3,
          },
        ],
        truncated: false,
        transport: 'tiktok-public-endpoint',
      }),
    };
    const comments: any = {
      import: jest.fn().mockResolvedValue({ imported: 1, storedCount: 1 }),
      list: jest.fn(),
    };
    const service = new TikTokPublicCommentsService(runner, comments);

    await expect(service.syncVideo('open-a', '123456')).resolves.toEqual({
      source: 'tiktok-public-endpoint',
      videoId: '123456',
      fetched: 1,
      imported: 1,
      storedCount: 1,
      truncated: false,
    });
    expect(comments.import).toHaveBeenCalledWith('open-a', '123456', [
      expect.objectContaining({ commentId: 'comment-1', text: 'Xin chào' }),
    ]);
  });

  it('keeps existing rows when a public video currently has no comments', async () => {
    const runner: any = {
      status: jest.fn().mockReturnValue({ enabled: true }),
      comments: jest.fn().mockResolvedValue({ comments: [], truncated: false }),
    };
    const comments: any = {
      import: jest.fn(),
      list: jest.fn().mockResolvedValue({ storedCount: 4 }),
    };
    const service = new TikTokPublicCommentsService(runner, comments);

    await expect(service.syncVideo('open-a', '123456')).resolves.toEqual(
      expect.objectContaining({ fetched: 0, imported: 0, storedCount: 4 }),
    );
    expect(comments.import).not.toHaveBeenCalled();
  });
});
