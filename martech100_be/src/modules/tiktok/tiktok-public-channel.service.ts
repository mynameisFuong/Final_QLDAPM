import { BadRequestException, Injectable } from '@nestjs/common';
import { TikTokConnectionType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { publicAccount, TikTokQueryService } from './tiktok-query.service';
import {
  PublicTikTokChannelResult,
  PublicTikTokVideo,
  TikTokPublicChannelRunner,
} from './tiktok-public-channel-runner.service';
import { vietnamSnapshotDate } from './tiktok-snapshot-date';
import { I18nContext } from 'nestjs-i18n';

const asBigInt = (value: number | null) =>
  value === null ? null : BigInt(value);

export function usernameFromTikTokChannelUrl(channelUrl: string): string {
  const trimmed = channelUrl.trim();
  if (!trimmed) {
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.invalidChannelUrl') ??
        'URL kênh TikTok không hợp lệ.',
    );
  }
  if (!trimmed.includes(':') && !trimmed.includes('/')) {
    const handle = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
    if (!/^[A-Za-z0-9._]{1,64}$/.test(handle)) {
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.invalidUsername') ??
          'Username TikTok không hợp lệ.',
      );
    }
    return handle;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.invalidChannelUrl') ??
        'URL kênh TikTok không hợp lệ.',
    );
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    parsed.protocol !== 'https:' ||
    (hostname !== 'tiktok.com' && !hostname.endsWith('.tiktok.com'))
  )
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.onlyTiktokDomain') ??
        'Chỉ chấp nhận URL kênh thuộc tên miền tiktok.com.',
    );
  const match = parsed.pathname.match(/^\/@([^/]+)\/?$/);
  if (!match)
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.urlMustMatchUsernameFormat') ??
        'URL phải có dạng https://www.tiktok.com/@username.',
    );
  let username: string;
  try {
    username = decodeURIComponent(match[1]);
  } catch {
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.invalidUsernameInUrl') ??
        'Username trong URL TikTok không hợp lệ.',
    );
  }
  if (!/^[A-Za-z0-9._]{1,64}$/.test(username))
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.invalidUsername') ??
        'Username TikTok không hợp lệ.',
    );
  return username;
}

@Injectable()
export class TikTokPublicChannelService {
  private readonly running = new Map<
    string,
    Promise<ReturnType<typeof publicAccount>>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: TikTokPublicChannelRunner,
    private readonly query: TikTokQueryService,
  ) {}

  status() {
    return this.runner.status();
  }

  async connect(channelUrl: string, user: AuthenticatedUser, orgId: string) {
    const username = usernameFromTikTokChannelUrl(channelUrl.trim());
    return this.crawlAndSave(username, user.id, undefined, orgId);
  }

  async syncAccount(openId: string) {
    const pending = this.running.get(openId);
    if (pending) return pending;
    const account = await this.prisma.tikTokAccount.findUnique({
      where: { openId },
    });
    if (
      !account ||
      account.connectionType !== TikTokConnectionType.PUBLIC_CRAWL ||
      !account.publicUsername
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.notPublicChannel'),
      );
    const operation = this.crawlAndSave(
      account.publicUsername,
      account.connectedById ?? undefined,
      openId,
    ).finally(() => this.running.delete(openId));
    this.running.set(openId, operation);
    return operation;
  }

  private publicOpenId(
    result: PublicTikTokChannelResult,
    connectedById: string,
    orgId: string,
  ) {
    const identity =
      result.profile.secUid || result.profile.username.toLowerCase();
    const fingerprint = createHash('sha256')
      .update(orgId + ':' + identity)
      .digest('hex');
    return `public:${connectedById}:${fingerprint}`;
  }

  private async crawlAndSave(
    username: string,
    connectedById?: string,
    expectedOpenId?: string,
    orgId?: string,
  ) {
    let result: PublicTikTokChannelResult;
    try {
      result = await this.runner.channel(username);
    } catch (error) {
      if (expectedOpenId)
        await this.prisma.tikTokAccount.update({
          where: { openId: expectedOpenId },
          data: {
            lastSyncStatus: 'FAILED',
            lastSyncError:
              error instanceof Error
                ? error.message.slice(0, 500)
                : 'Không thể crawl dữ liệu kênh TikTok.',
          },
        });
      throw error;
    }

    if (!expectedOpenId && (!connectedById || !orgId))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.cannotDetermineConnector'),
      );
    const openId =
      expectedOpenId || this.publicOpenId(result, connectedById!, orgId!);
    const canonicalUrl = `https://www.tiktok.com/@${result.profile.username}`;
    const capturedAt = new Date();
    const warning = result.warnings?.length
      ? result.warnings.join(' ').slice(0, 500)
      : null;
    const account = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.tikTokAccount.upsert({
        where: { openId },
        create: {
          openId,
          displayName: result.profile.displayName,
          avatarUrl: result.profile.avatarUrl,
          connectionType: TikTokConnectionType.PUBLIC_CRAWL,
          publicUsername: result.profile.username,
          publicChannelUrl: canonicalUrl,
          accessToken: null,
          refreshToken: null,
          accessExpiresAt: null,
          refreshExpiresAt: null,
          scopes: ['public.profile', 'user.info.stats', 'video.list'],
          followerCount: asBigInt(result.profile.followerCount),
          followingCount: asBigInt(result.profile.followingCount),
          likesCount: asBigInt(result.profile.likesCount),
          videoCount: asBigInt(result.profile.videoCount),
          connectedById,
          orgId,
          lastSyncedAt: capturedAt,
          lastSyncStatus: warning ? 'PARTIAL' : 'SUCCESS',
          lastSyncError: warning,
          syncTruncated: result.truncated,
        },
        update: {
          displayName: result.profile.displayName,
          avatarUrl: result.profile.avatarUrl,
          connectionType: TikTokConnectionType.PUBLIC_CRAWL,
          publicUsername: result.profile.username,
          publicChannelUrl: canonicalUrl,
          scopes: ['public.profile', 'user.info.stats', 'video.list'],
          followerCount: asBigInt(result.profile.followerCount),
          followingCount: asBigInt(result.profile.followingCount),
          likesCount: asBigInt(result.profile.likesCount),
          videoCount: asBigInt(result.profile.videoCount),
          ...(connectedById ? { connectedById } : {}),
          lastSyncedAt: capturedAt,
          lastSyncStatus: warning ? 'PARTIAL' : 'SUCCESS',
          lastSyncError: warning,
          syncTruncated: result.truncated,
        },
      });

      for (const video of result.videos) {
        const data = this.videoData(video, capturedAt);
        const savedVideo = await tx.tikTokVideo.upsert({
          where: {
            accountId_videoId: { accountId: saved.id, videoId: video.id },
          },
          create: { accountId: saved.id, videoId: video.id, ...data },
          update: data,
        });
        const date = vietnamSnapshotDate(capturedAt);
        await tx.tikTokVideoMetricSnapshot.upsert({
          where: { videoId_date: { videoId: savedVideo.id, date } },
          create: {
            accountId: saved.id,
            videoId: savedVideo.id,
            date,
            views: asBigInt(video.views),
            likes: asBigInt(video.likes),
            comments: asBigInt(video.comments),
            shares: asBigInt(video.shares),
            capturedAt,
          },
          update: {
            views: asBigInt(video.views),
            likes: asBigInt(video.likes),
            comments: asBigInt(video.comments),
            shares: asBigInt(video.shares),
            capturedAt,
          },
        });
      }

      if (result.storySyncComplete) {
        const storyIds = result.videos
          .filter((video) => video.sourceType === 'STORY')
          .map((video) => video.id);
        await tx.tikTokVideo.deleteMany({
          where: {
            accountId: saved.id,
            sourceType: 'STORY',
            ...(storyIds.length ? { videoId: { notIn: storyIds } } : {}),
          },
        });
      }

      if (result.profile.followerCount !== null) {
        const date = vietnamSnapshotDate(capturedAt);
        await tx.tikTokFollowerSnapshot.upsert({
          where: { accountId_date: { accountId: saved.id, date } },
          create: {
            accountId: saved.id,
            date,
            followerCount: BigInt(result.profile.followerCount),
            capturedAt,
          },
          update: {
            followerCount: BigInt(result.profile.followerCount),
            capturedAt,
          },
        });
      }
      return saved;
    });
    return publicAccount(await this.query.account(account.openId));
  }

  private videoData(video: PublicTikTokVideo, syncedAt: Date) {
    return {
      title: video.title,
      description: video.description,
      shareUrl: video.shareUrl,
      coverImageUrl: video.coverImageUrl,
      embedLink: video.embedLink,
      playUrl: video.playUrl,
      musicUrl: video.musicUrl,
      musicTitle: video.musicTitle,
      musicAuthor: video.musicAuthor,
      contentType: video.contentType,
      sourceType: video.sourceType,
      imageUrls: video.imageUrls,
      publishedAt:
        video.publishedAt === null ? null : new Date(video.publishedAt * 1000),
      duration: video.duration,
      height: video.height,
      width: video.width,
      isAigc: video.isAigc,
      views: asBigInt(video.views),
      likes: asBigInt(video.likes),
      comments: asBigInt(video.comments),
      shares: asBigInt(video.shares),
      syncedAt,
    };
  }
}
