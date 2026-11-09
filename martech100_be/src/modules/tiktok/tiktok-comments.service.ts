import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { I18nContext } from 'nestjs-i18n';

export type ImportedTikTokComment = {
  commentId: string;
  text: string;
  imageUrl?: string;
  parentCommentId?: string;
  username?: string;
  displayName?: string;
  createdAt?: string;
  likes?: number;
  replies?: number;
  status?: string;
};

@Injectable()
export class TikTokCommentsService {
  constructor(private readonly prisma: PrismaService) {}

  private async video(openId: string, providerVideoId: string) {
    const account = await this.prisma.tikTokAccount.findUnique({
      where: { openId },
      select: { id: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const video = await this.prisma.tikTokVideo.findUnique({
      where: {
        accountId_videoId: { accountId: account.id, videoId: providerVideoId },
      },
      select: { id: true, comments: true },
    });
    if (!video)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.videoNotOwnedByAccount'),
      );
    return { accountId: account.id, video };
  }

  async list(openId: string, providerVideoId: string, cursor = 0) {
    const { video } = await this.video(openId, providerVideoId);
    const [rows, storedCount] = await Promise.all([
      this.prisma.tikTokComment.findMany({
        where: { videoId: video.id },
        orderBy: [{ createdAt: 'desc' }, { providerCommentId: 'desc' }],
        skip: cursor,
        take: 51,
      }),
      this.prisma.tikTokComment.count({ where: { videoId: video.id } }),
    ]);
    return {
      comments: rows.slice(0, 50).map((row) => ({
        commentId: row.providerCommentId,
        parentCommentId: row.parentCommentId,
        text: row.text,
        imageUrl: row.imageUrl,
        username: row.authorUsername,
        displayName: row.authorDisplayName,
        createdAt: row.createdAt?.toISOString() ?? null,
        likes: row.likeCount === null ? null : Number(row.likeCount),
        replies: row.replyCount === null ? null : Number(row.replyCount),
        status: row.status,
        importedAt: row.importedAt.toISOString(),
      })),
      storedCount,
      providerCommentCount:
        video.comments === null ? null : Number(video.comments),
      cursor: rows.length > 50 ? cursor + 50 : null,
      hasMore: rows.length > 50,
      source: 'database',
    };
  }

  async import(
    openId: string,
    providerVideoId: string,
    comments: ImportedTikTokComment[],
  ) {
    if (!comments.length || comments.length > 500)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.importCommentCountRange'),
      );
    if (comments.some((comment) => !comment.text?.trim() && !comment.imageUrl))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.commentNeedsTextOrImage'),
      );
    const { accountId, video } = await this.video(openId, providerVideoId);
    const unique = new Map(
      comments.map((comment) => [comment.commentId, comment]),
    );
    const importedAt = new Date();
    await this.prisma.$transaction(
      [...unique.values()].map((comment) => {
        const data = {
          accountId,
          text: comment.text,
          imageUrl: comment.imageUrl || null,
          parentCommentId: comment.parentCommentId || null,
          authorUsername: comment.username || null,
          authorDisplayName: comment.displayName || null,
          createdAt: comment.createdAt ? new Date(comment.createdAt) : null,
          likeCount: comment.likes === undefined ? null : BigInt(comment.likes),
          replyCount:
            comment.replies === undefined ? null : BigInt(comment.replies),
          status: comment.status || null,
          importedAt,
        };
        return this.prisma.tikTokComment.upsert({
          where: {
            videoId_providerCommentId: {
              videoId: video.id,
              providerCommentId: comment.commentId,
            },
          },
          create: {
            ...data,
            videoId: video.id,
            providerCommentId: comment.commentId,
          },
          update: data,
        });
      }),
    );
    return {
      imported: unique.size,
      storedCount: await this.prisma.tikTokComment.count({
        where: { videoId: video.id },
      }),
    };
  }
}
