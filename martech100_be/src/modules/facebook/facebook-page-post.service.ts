import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import { extractPostMedia } from '../insights/insights.util';
import { FacebookTokenService } from './facebook-token.service';
import { PageAction, PagePermissionService } from './page-permission.service';
import { FacebookPostPublishedWebhookEvent } from '../webhook-apps/events/facebook-post-published.webhook-event';
import { I18nContext } from 'nestjs-i18n';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];
const ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
];

export interface PagePostMediaFile {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

export interface MultiPagePostResult {
  succeeded: { pageId: string; postId: string }[];
  failed: { pageId: string; error: string }[];
}

@Injectable()
export class FacebookPagePostService {
  private readonly logger = new Logger(FacebookPagePostService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PagePermissionService,
    private readonly tokens: FacebookTokenService,
    private readonly graph: FbGraphService,
    private readonly postPublishedWebhook: FacebookPostPublishedWebhookEvent,
  ) {}

  async createPost(
    userId: string,
    pageId: string,
    message?: string,
    file?: PagePostMediaFile,
  ) {
    const trimmedMessage = message?.trim();
    if (!trimmedMessage && !file) {
      throw new BadRequestException(
        I18nContext.current()!.t('facebook.postRequiresMessageOrMedia'),
      );
    }
    const mediaKind = file ? this.validateMediaFile(file) : undefined;

    await this.permissions.assertAllowed(
      userId,
      pageId,
      PageAction.CREATE_POST,
    );

    const pageAccessToken = await this.tokens.resolvePageTokenForAction(
      userId,
      pageId,
      PageAction.CREATE_POST,
    );
    const page = await this.prisma.facebookPageResource.findUnique({
      where: { id: pageId },
      select: { facebookPageId: true },
    });
    if (!page) {
      throw new NotFoundException(
        I18nContext.current()!.t('facebook.facebookPageNotFound'),
      );
    }

    let postId: string;
    if (!file) {
      const post = await this.graph.createPagePost(
        page.facebookPageId,
        trimmedMessage!,
        pageAccessToken,
        userId,
      );
      postId = post.id;
    } else {
      const uploadedFile = {
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
      };
      if (mediaKind === 'image') {
        const photo = await this.graph.createPagePhoto(
          page.facebookPageId,
          pageAccessToken,
          uploadedFile,
          trimmedMessage,
          userId,
        );
        postId = photo.post_id ?? photo.id;
      } else {
        const video = await this.graph.createPageVideo(
          page.facebookPageId,
          pageAccessToken,
          uploadedFile,
          trimmedMessage,
          userId,
        );
        postId = video.id;
      }
    }

    await this.savePostInsight(page.facebookPageId, postId, pageAccessToken);

    await this.postPublishedWebhook.emit(userId, {
      pageId,
      facebookPageId: page.facebookPageId,
      postId,
      message: trimmedMessage,
    });

    return { id: postId };
  }

  /**
   * Mirrors the post into `page_post_insights` right away (same shape the
   * insights cron later fills in), so it and its image/video links show up
   * without waiting for the next sync. The Facebook post already succeeded
   * by the time this runs, so a failure here is logged, not thrown.
   */
  private async savePostInsight(
    facebookPageId: string,
    postId: string,
    pageAccessToken: string,
  ): Promise<void> {
    try {
      const page = await this.prisma.facebookPage.findUnique({
        where: { pageId: facebookPageId },
        select: { id: true },
      });
      if (!page) {
        return;
      }

      const fullPost = await this.graph.getPost(postId, pageAccessToken);
      const { imageUrls, videoUrl } = extractPostMedia(fullPost);
      const data = {
        message: fullPost.message ?? null,
        permalink: fullPost.permalink_url ?? null,
        mediaType:
          fullPost.attachments?.data?.[0]?.media_type ??
          fullPost.status_type ??
          null,
        imageUrls: imageUrls.length
          ? (imageUrls as Prisma.InputJsonValue)
          : Prisma.DbNull,
        videoUrl,
        publishedAt: new Date(fullPost.created_time),
      };

      await this.prisma.pagePostInsight.upsert({
        where: { pageId_postId: { pageId: page.id, postId } },
        create: { pageId: page.id, postId, ...data },
        update: data,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to save page_post_insights for post ${postId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async createMultiPagePost(
    userId: string,
    pageIds: string[],
    message?: string,
    file?: PagePostMediaFile,
  ): Promise<MultiPagePostResult> {
    const results = await Promise.allSettled(
      pageIds.map((pageId) => this.createPost(userId, pageId, message, file)),
    );

    const succeeded: MultiPagePostResult['succeeded'] = [];
    const failed: MultiPagePostResult['failed'] = [];

    results.forEach((result, index) => {
      const pageId = pageIds[index];
      if (result.status === 'fulfilled') {
        succeeded.push({ pageId, postId: result.value.id });
      } else {
        failed.push({ pageId, error: this.toErrorMessage(result.reason) });
      }
    });

    return { succeeded, failed };
  }

  private validateMediaFile(file: PagePostMediaFile): 'image' | 'video' {
    if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      if (file.size > MAX_IMAGE_BYTES) {
        throw new BadRequestException(
          I18nContext.current()!.t('facebook.imageTooLarge'),
        );
      }
      return 'image';
    }
    if (ALLOWED_VIDEO_TYPES.includes(file.mimetype)) {
      if (file.size > MAX_VIDEO_BYTES) {
        throw new BadRequestException(
          I18nContext.current()!.t('facebook.videoTooLarge'),
        );
      }
      return 'video';
    }
    throw new BadRequestException(
      I18nContext.current()!.t('facebook.unsupportedMediaType'),
    );
  }

  private toErrorMessage(reason: unknown): string {
    if (reason instanceof HttpException) {
      const response = reason.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : (response as { message?: string | string[] })?.message;
      if (Array.isArray(message)) return message.join('; ');
      if (message) return message;
      return reason.message;
    }
    if (reason instanceof Error) return reason.message;
    return String(reason);
  }
}
