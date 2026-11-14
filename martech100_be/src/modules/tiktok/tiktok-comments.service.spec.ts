import { NotFoundException } from '@nestjs/common';
import { TikTokCommentsService } from './tiktok-comments.service';

describe('TikTok comment storage', () => {
  let prisma: any;
  let service: TikTokCommentsService;

  beforeEach(() => {
    prisma = {
      tikTokAccount: { findUnique: jest.fn().mockResolvedValue({ id: 'account-a' }) },
      tikTokVideo: { findUnique: jest.fn().mockResolvedValue({ id: 'video-a', comments: 7n }) },
      tikTokComment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(2),
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn((operations) => Promise.all(operations)),
    };
    service = new TikTokCommentsService(prisma);
  });

  it('resolves the video through the requested account before reading comments', async () => {
    await service.list('open-a', 'provider-video', 50);
    expect(prisma.tikTokVideo.findUnique).toHaveBeenCalledWith({
      where: { accountId_videoId: { accountId: 'account-a', videoId: 'provider-video' } },
      select: { id: true, comments: true },
    });
    expect(prisma.tikTokComment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { videoId: 'video-a' }, skip: 50, take: 51,
    }));
  });

  it('rejects a video belonging to another account', async () => {
    prisma.tikTokVideo.findUnique.mockResolvedValue(null);
    await expect(service.import('open-a', 'other-video', [{ commentId: '1', text: 'Hello' }]))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.tikTokComment.upsert).not.toHaveBeenCalled();
  });

  it('upserts repeated comment IDs once without changing the provider aggregate counter', async () => {
    const result = await service.import('open-a', 'provider-video', [
      { commentId: '123', text: 'Old' },
      { commentId: '123', text: 'New', likes: 2 },
    ]);
    expect(result).toEqual({ imported: 1, storedCount: 2 });
    expect(prisma.tikTokComment.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.tikTokComment.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { videoId_providerCommentId: { videoId: 'video-a', providerCommentId: '123' } },
      update: expect.objectContaining({ text: 'New', likeCount: 2n }),
    }));
    expect(prisma.tikTokVideo.update).toBeUndefined();
  });

  it('serializes stored BigInt counts and keeps provider total separate', async () => {
    prisma.tikTokComment.findMany.mockResolvedValue([{
      providerCommentId: '123', parentCommentId: null, text: 'Hello',
      authorUsername: null, authorDisplayName: null, createdAt: null,
      likeCount: 3n, replyCount: 1n, status: 'PUBLIC', importedAt: new Date('2026-10-06T00:00:00Z'),
    }]);
    const result = await service.list('open-a', 'provider-video');
    expect(result.storedCount).toBe(2);
    expect(result.providerCommentCount).toBe(7);
    expect(result.comments[0].likes).toBe(3);
    expect(() => JSON.stringify(result)).not.toThrow();
  });
});
