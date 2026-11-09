import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { I18nContext } from 'nestjs-i18n';
import { YouTubeCommentReceivedWebhookEvent } from '../webhook-apps/events/youtube-comment-received.webhook-event';
import { YouTubeCommentRepliedWebhookEvent } from '../webhook-apps/events/youtube-comment-replied.webhook-event';

type ApiComment = {
  id: string;
  snippet?: {
    channelId?: string;
    parentId?: string;
    textDisplay?: string;
    textOriginal?: string;
    authorDisplayName?: string;
    authorProfileImageUrl?: string;
    publishedAt?: string;
    updatedAt?: string;
    likeCount?: number;
    authorChannelId?: { value?: string };
  };
};
type ApiThread = {
  id: string;
  snippet?: {
    videoId?: string;
    totalReplyCount?: number;
    canReply?: boolean;
    topLevelComment?: ApiComment;
  };
};
type ApiResult<T> = {
  items?: T[];
  nextPageToken?: string;
  error?: { message?: string; errors?: { reason?: string }[] };
};

@Injectable()
export class YouTubeCommentsService {
  private readonly logger = new Logger(YouTubeCommentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: YouTubeOAuthService,
    private readonly commentReceivedWebhook: YouTubeCommentReceivedWebhookEvent,
    private readonly commentRepliedWebhook: YouTubeCommentRepliedWebhookEvent,
  ) {}

  hasWebhookSubscribers(userId: string): Promise<boolean> {
    return this.commentReceivedWebhook.hasSubscribers(userId);
  }

  /** Called after a channel sync detects a changed comment count. The first
   * scan establishes a historical baseline; later scans only emit new IDs. */
  async observeLatest(
    userId: string,
    channelId: string,
    videoId: string,
    token: string,
    commentCount: bigint | null,
  ): Promise<void> {
    const watch = await this.prisma.youTubeCommentWatch.findUnique({
      where: { videoId },
    });
    if (watch && watch.commentCount === commentCount) return;
    if (commentCount === 0n && !watch) {
      await this.prisma.youTubeCommentWatch.create({ data: { videoId, commentCount } });
      return;
    }
    const result = await this.request<ApiResult<ApiThread>>(
      'commentThreads',
      { part: 'snippet', videoId, maxResults: '100', order: 'time', textFormat: 'plainText' },
      token,
    );
    const comments = (result.items ?? [])
      .map((thread) => thread.snippet?.topLevelComment)
      .filter((comment): comment is ApiComment => Boolean(comment?.id));

    if (!watch) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.youTubeObservedComment.createMany({
            data: comments.map((comment) => ({ id: comment.id, videoId })),
            skipDuplicates: true,
          });
          await tx.youTubeCommentWatch.create({ data: { videoId, commentCount } });
        });
      } catch (error) {
        // Another sync may have initialized the same video concurrently.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
      return;
    }

    for (const comment of comments) {
      let inserted = false;
      try {
        await this.prisma.youTubeObservedComment.create({
          data: { id: comment.id, videoId },
        });
        inserted = true;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
      if (!inserted || comment.snippet?.authorChannelId?.value === channelId) continue;
      try {
        await this.commentReceivedWebhook.emit(userId, {
          channelId,
          videoId,
          commentId: comment.id,
          authorDisplayName: comment.snippet?.authorDisplayName ?? null,
          text: comment.snippet?.textOriginal ?? comment.snippet?.textDisplay ?? null,
          publishedAt: comment.snippet?.publishedAt ?? null,
          url: `https://www.youtube.com/watch?v=${videoId}&lc=${encodeURIComponent(comment.id)}`,
        });
      } catch (error) {
        this.logger.warn(`YouTube comment webhook failed for ${comment.id}: ${String(error)}`);
      }
    }
    await this.prisma.youTubeCommentWatch.update({
      where: { videoId },
      data: { commentCount },
    });
  }

  private async authorize(userId: string, channelId: string, videoId: string) {
    const [connection, video] = await Promise.all([
      this.prisma.youTubeConnection.findUnique({
        where: { userId_channelId: { userId, channelId } },
        select: { scopes: true, revokedAt: true },
      }),
      this.prisma.youTubeVideo.findFirst({
        where: { id: videoId, channelId, available: true },
        select: { id: true },
      }),
    ]);
    if (!connection || connection.revokedAt)
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.channelNotConnected'),
      );
    if (
      !connection.scopes
        .split(/\s+/)
        .includes('https://www.googleapis.com/auth/youtube.force-ssl')
    )
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.needReconnectForComments'),
      );
    if (!video)
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.videoNotInChannel'),
      );
    const token = await this.oauth.accessTokenForChannel(userId, channelId);
    if (!token)
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.noChannelConnectionPermission'),
      );
    const owned = await this.request<{
      items?: { id: string }[];
      nextPageToken?: string;
    }>('channels', { part: 'id', mine: 'true', maxResults: '50' }, token);
    if (
      owned.nextPageToken ||
      !owned.items?.some((item) => item.id === channelId)
    )
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.googleAccountNoLongerManagesChannel'),
      );
    return token;
  }

  private async request<T>(
    path: string,
    params: Record<string, string>,
    token: string,
    body?: unknown,
  ): Promise<T> {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
    Object.entries(params).forEach(([key, value]) =>
      url.searchParams.set(key, value),
    );
    let response: Response;
    try {
      response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException(
        'Không kết nối được YouTube để xử lý bình luận.',
      );
    }
    const data = (await response.json().catch(() => ({}))) as T &
      ApiResult<unknown>;
    if (!response.ok) {
      const reason = data.error?.errors?.[0]?.reason;
      if (reason === 'commentsDisabled')
        throw new BadRequestException(
          I18nContext.current()!.t('youtube.commentsDisabled'),
        );
      if (reason === 'operationNotSupported')
        throw new BadRequestException(
          I18nContext.current()!.t('youtube.cannotReplyToComment'),
        );
      if (response.status === 403)
        throw new ForbiddenException(
          I18nContext.current()!.t('youtube.commentPermissionDenied'),
        );
      throw new BadGatewayException(
        data.error?.message ?? `YouTube trả lỗi ${response.status}.`,
      );
    }
    return data;
  }

  async list(
    userId: string,
    channelId: string,
    videoId: string,
    pageToken?: string,
  ) {
    const token = await this.authorize(userId, channelId, videoId);
    if (
      pageToken &&
      (pageToken.length > 2048 || /[\u0000-\u001f]/.test(pageToken))
    )
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidCommentPageToken'),
      );
    const result = await this.request<ApiResult<ApiThread>>(
      'commentThreads',
      {
        part: 'snippet',
        videoId,
        maxResults: '20',
        order: 'time',
        textFormat: 'plainText',
        ...(pageToken ? { pageToken } : {}),
      },
      token,
    );
    return {
      comments: (result.items ?? []).map((thread) => ({
        id: thread.id,
        videoId: thread.snippet?.videoId,
        totalReplyCount: thread.snippet?.totalReplyCount ?? 0,
        canReply: thread.snippet?.canReply ?? false,
        topLevelComment: thread.snippet?.topLevelComment,
      })),
      nextPageToken: result.nextPageToken ?? null,
    };
  }

  async replies(
    userId: string,
    channelId: string,
    videoId: string,
    parentId: string,
    pageToken?: string,
  ) {
    const token = await this.authorize(userId, channelId, videoId);
    if (!parentId || parentId.length > 256)
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidComment'),
      );
    const parent = await this.request<ApiResult<ApiComment>>(
      'comments',
      { part: 'snippet', id: parentId, textFormat: 'plainText' },
      token,
    );
    if (
      parent.items?.[0]?.snippet?.channelId !== channelId ||
      parent.items[0].snippet?.parentId
    )
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.commentNotInChannel'),
      );
    if (
      pageToken &&
      (pageToken.length > 2048 || /[\u0000-\u001f]/.test(pageToken))
    )
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidReplyPageToken'),
      );
    const result = await this.request<ApiResult<ApiComment>>(
      'comments',
      {
        part: 'snippet',
        parentId,
        maxResults: '50',
        textFormat: 'plainText',
        ...(pageToken ? { pageToken } : {}),
      },
      token,
    );
    return {
      replies: result.items ?? [],
      nextPageToken: result.nextPageToken ?? null,
    };
  }

  async reply(
    userId: string,
    channelId: string,
    videoId: string,
    parentId: string,
    text: string,
  ) {
    const value = text?.trim();
    if (!value || value.length > 10000)
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.replyLengthRange'),
      );
    const token = await this.authorize(userId, channelId, videoId);
    if (!parentId || parentId.length > 256)
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidComment'),
      );
    const parent = await this.request<ApiResult<ApiComment>>(
      'comments',
      { part: 'snippet', id: parentId, textFormat: 'plainText' },
      token,
    );
    if (
      parent.items?.[0]?.snippet?.channelId !== channelId ||
      parent.items[0].snippet?.parentId
    )
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.commentNotInChannel'),
      );
    const reply = await this.request<ApiComment>('comments', { part: 'snippet' }, token, {
      snippet: { parentId, textOriginal: value },
    });
    try {
      await this.commentRepliedWebhook.emit(userId, {
        channelId,
        videoId,
        parentCommentId: parentId,
        replyId: reply.id,
        text: value,
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&lc=${encodeURIComponent(reply.id)}`,
      });
    } catch (error) {
      this.logger.warn(`YouTube reply webhook failed for ${reply.id}: ${String(error)}`);
    }
    return reply;
  }
}
