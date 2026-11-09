import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TikTokBusinessCredential } from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  TikTokCommentsService,
  ImportedTikTokComment,
} from './tiktok-comments.service';
import {
  BusinessComment,
  TikTokBusinessApiService,
} from './tiktok-business-api.service';
import { I18nContext } from 'nestjs-i18n';

function toImported(
  comment: BusinessComment,
  videoId: string,
  parentCommentId?: string,
): ImportedTikTokComment {
  if (
    typeof comment.comment_id !== 'string' ||
    !comment.comment_id ||
    (comment.video_id && String(comment.video_id) !== videoId)
  )
    throw new ServiceUnavailableException(
      'TikTok Business trả bình luận sai video hoặc thiếu ID.',
    );
  const seconds = comment.create_time ? Number(comment.create_time) : NaN;
  return {
    commentId: comment.comment_id,
    text: comment.text ?? '',
    imageUrl: comment.image_url,
    parentCommentId: comment.parent_comment_id || parentCommentId,
    username: comment.username,
    displayName: comment.display_name,
    createdAt: Number.isFinite(seconds)
      ? new Date(seconds * 1000).toISOString()
      : undefined,
    likes: comment.likes,
    replies: comment.replies,
    status: comment.status,
  };
}

@Injectable()
export class TikTokBusinessCommentsService {
  private readonly running = new Map<
    string,
    Promise<{ syncedVideos: number; imported: number; truncated: boolean }>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TikTokBusinessApiService,
    private readonly encryption: TokenEncryptionService,
    private readonly comments: TikTokCommentsService,
    private readonly config: ConfigService,
  ) {}

  async status(openId: string) {
    const account = await this.prisma.tikTokAccount.findUnique({
      where: { openId },
      select: { id: true },
    });
    if (!account)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const credential = await this.prisma.tikTokBusinessCredential.findUnique({
      where: { accountId: account.id },
    });
    return {
      configured: this.api.isConfigured(),
      authorized: Boolean(credential),
      lastSyncedAt: credential?.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: credential?.lastSyncStatus ?? 'NOT_CONNECTED',
      lastSyncError: credential?.lastSyncError ?? null,
      syncTruncated: credential?.syncTruncated ?? false,
    };
  }

  async connect(accountId: string, authCode: string) {
    const token = await this.api.exchange(authCode);
    await this.prisma.tikTokBusinessCredential.upsert({
      where: { accountId },
      create: {
        accountId,
        businessOpenId: token.open_id,
        accessToken: this.encryption.encrypt(token.access_token),
        refreshToken: this.encryption.encrypt(token.refresh_token!),
        accessExpiresAt: new Date(Date.now() + token.expires_in * 1000),
      },
      update: {
        businessOpenId: token.open_id,
        accessToken: this.encryption.encrypt(token.access_token),
        refreshToken: this.encryption.encrypt(token.refresh_token!),
        accessExpiresAt: new Date(Date.now() + token.expires_in * 1000),
        lastSyncStatus: 'NEVER',
        lastSyncError: null,
        syncTruncated: false,
      },
    });
    const account = await this.prisma.tikTokAccount.findUniqueOrThrow({
      where: { id: accountId },
      select: { openId: true },
    });
    await this.syncAccount(account.openId).catch(() => undefined);
    return { connected: true, openId: account.openId };
  }

  async syncAll() {
    const accounts = await this.prisma.tikTokAccount.findMany({
      where: { businessCredential: { isNot: null } },
      select: { openId: true },
    });
    const failed: string[] = [];
    for (const account of accounts) {
      try {
        await this.syncAccount(account.openId);
      } catch {
        failed.push(account.openId);
      }
    }
    return { attempted: accounts.length, failed };
  }

  syncAccount(openId: string) {
    const pending = this.running.get(openId);
    if (pending) return pending;
    const operation = this.performSync(openId).finally(() =>
      this.running.delete(openId),
    );
    this.running.set(openId, operation);
    return operation;
  }

  async reply(
    openId: string,
    videoId: string,
    commentId: string,
    text: string,
  ) {
    const account = await this.prisma.tikTokAccount.findUnique({
      where: { openId },
      select: { id: true },
    });
    if (!account)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const video = await this.prisma.tikTokVideo.findUnique({
      where: { accountId_videoId: { accountId: account.id, videoId } },
      select: { id: true },
    });
    if (!video)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.videoNotOwnedByAccount'),
      );
    const parent = await this.prisma.tikTokComment.findUnique({
      where: {
        videoId_providerCommentId: {
          videoId: video.id,
          providerCommentId: commentId,
        },
      },
      select: { providerCommentId: true },
    });
    if (!parent)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.commentNotSavedOrMismatch'),
      );
    const credential = await this.prisma.tikTokBusinessCredential.findUnique({
      where: { accountId: account.id },
    });
    if (!credential)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.noBusinessReplyPermission'),
      );

    const accessToken = await this.token(credential);
    const providerReply = await this.api.reply(
      accessToken,
      credential.businessOpenId,
      videoId,
      commentId,
      text,
    );
    const imported = toImported(providerReply, videoId, commentId);
    await this.comments.import(openId, videoId, [imported]);
    await this.prisma.tikTokComment.updateMany({
      where: { videoId: video.id, providerCommentId: commentId },
      data: { replyCount: { increment: 1 } },
    });
    return {
      sent: true,
      comment: {
        commentId: imported.commentId,
        parentCommentId: imported.parentCommentId ?? commentId,
        text: imported.text,
        imageUrl: imported.imageUrl ?? null,
        username: imported.username ?? null,
        displayName: imported.displayName ?? null,
        createdAt: imported.createdAt ?? new Date().toISOString(),
        likes: imported.likes ?? 0,
        replies: imported.replies ?? 0,
        status: imported.status ?? 'PUBLIC',
      },
    };
  }

  private async token(credential: TikTokBusinessCredential) {
    if (credential.accessExpiresAt.getTime() > Date.now() + 300_000)
      return this.encryption.decrypt(credential.accessToken);
    const refreshed = await this.api.refresh(
      this.encryption.decrypt(credential.refreshToken),
    );
    if (refreshed.open_id !== credential.businessOpenId)
      throw new ServiceUnavailableException(
        'TikTok Business open_id thay đổi; cần cấp quyền lại.',
      );
    const updated = await this.prisma.tikTokBusinessCredential.updateMany({
      where: {
        accountId: credential.accountId,
        accessToken: credential.accessToken,
      },
      data: {
        accessToken: this.encryption.encrypt(refreshed.access_token),
        refreshToken: refreshed.refresh_token
          ? this.encryption.encrypt(refreshed.refresh_token)
          : credential.refreshToken,
        accessExpiresAt: new Date(Date.now() + refreshed.expires_in * 1000),
      },
    });
    return updated.count
      ? refreshed.access_token
      : this.encryption.decrypt(
          (
            await this.prisma.tikTokBusinessCredential.findUniqueOrThrow({
              where: { accountId: credential.accountId },
            })
          ).accessToken,
        );
  }

  private async performSync(openId: string) {
    const account = await this.prisma.tikTokAccount.findUnique({
      where: { openId },
      select: { id: true },
    });
    if (!account)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const credential = await this.prisma.tikTokBusinessCredential.findUnique({
      where: { accountId: account.id },
    });
    if (!credential)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.noBusinessReadPermission'),
      );
    let syncedVideos = 0;
    let imported = 0;
    let truncated = false;
    try {
      const token = await this.token(credential);
      const videos = await this.prisma.tikTokVideo.findMany({
        where: { accountId: account.id },
        select: { videoId: true },
      });
      const maxPages =
        this.config.get<number>('tiktok.businessMaxPages') ?? 100;
      for (const video of videos) {
        let cursor = 0;
        const seen = new Set<number>();
        for (let page = 0; page < maxPages; page += 1) {
          const result = await this.api.comments(
            token,
            credential.businessOpenId,
            video.videoId,
            cursor,
          );
          const rows: ImportedTikTokComment[] = [];
          for (const comment of result.comments) {
            rows.push(toImported(comment, video.videoId));
            // TikTok documents inline reply IDs as numbers, which JSON may round.
            // Only persist string IDs; fetch the full reply endpoint otherwise.
            const inline = (comment.reply_list ?? []).filter(
              (reply) => typeof reply.comment_id === 'string',
            );
            for (const reply of inline)
              rows.push(toImported(reply, video.videoId, comment.comment_id));
            if (
              (comment.replies ?? 0) > inline.length &&
              comment.status !== 'HIDDEN'
            ) {
              let replyCursor = 0;
              const seenReplies = new Set<number>();
              for (let replyPage = 0; replyPage < maxPages; replyPage += 1) {
                const replies = await this.api.replies(
                  token,
                  credential.businessOpenId,
                  video.videoId,
                  comment.comment_id,
                  replyCursor,
                );
                for (const reply of replies.comments)
                  rows.push(
                    toImported(reply, video.videoId, comment.comment_id),
                  );
                if (!replies.hasMore) break;
                if (
                  replies.cursor === undefined ||
                  replies.cursor === replyCursor ||
                  seenReplies.has(replies.cursor) ||
                  replyPage + 1 === maxPages
                ) {
                  truncated = true;
                  break;
                }
                seenReplies.add(replies.cursor);
                replyCursor = replies.cursor;
              }
            } else if ((comment.replies ?? 0) > inline.length) truncated = true;
          }
          if (rows.length) {
            // The import method validates ownership and deduplicates provider IDs.
            for (let start = 0; start < rows.length; start += 500) {
              imported += (
                await this.comments.import(
                  openId,
                  video.videoId,
                  rows.slice(start, start + 500),
                )
              ).imported;
            }
          }
          if (!result.hasMore) break;
          if (
            result.cursor === undefined ||
            result.cursor === cursor ||
            seen.has(result.cursor) ||
            page + 1 === maxPages
          ) {
            truncated = true;
            break;
          }
          seen.add(result.cursor);
          cursor = result.cursor;
        }
        syncedVideos += 1;
      }
      await this.prisma.tikTokBusinessCredential.update({
        where: { accountId: account.id },
        data: {
          lastSyncedAt: new Date(),
          lastSyncStatus: truncated ? 'PARTIAL' : 'SUCCESS',
          lastSyncError: truncated
            ? 'Một số bình luận hoặc phản hồi chưa được đọc hết.'
            : null,
          syncTruncated: truncated,
        },
      });
      return { syncedVideos, imported, truncated };
    } catch (error) {
      await this.prisma.tikTokBusinessCredential.update({
        where: { accountId: account.id },
        data: {
          lastSyncStatus: syncedVideos || imported ? 'PARTIAL' : 'FAILED',
          lastSyncError:
            error instanceof Error
              ? error.message.slice(0, 500)
              : 'Không thể đồng bộ bình luận.',
          syncTruncated: true,
        },
      });
      throw error;
    }
  }
}
