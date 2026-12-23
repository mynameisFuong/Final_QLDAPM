import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TikTokAccount, TikTokConnectionType } from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { TikTokApiService, ProviderVideo } from './tiktok-api.service';
import {
  publicAccount,
  scopesOf,
  TikTokQueryService,
} from './tiktok-query.service';
import { TikTokPublicChannelService } from './tiktok-public-channel.service';
import { vietnamSnapshotDate } from './tiktok-snapshot-date';
import { I18nContext } from 'nestjs-i18n';

const count = (value: number | undefined) =>
  value === undefined ? undefined : BigInt(value);

@Injectable()
export class TikTokSyncService {
  private readonly running = new Map<string, Promise<void>>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TikTokApiService,
    private readonly encryption: TokenEncryptionService,
    private readonly query: TikTokQueryService,
    private readonly config: ConfigService,
    private readonly publicChannels: TikTokPublicChannelService,
  ) {}

  async connect(code: string, userId: string, orgId: string) {
    const token = await this.api.token({ code });
    const scopes = token.scope
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean);
    const profile = await this.api.profile(
      token.access_token,
      scopes.includes('user.info.stats'),
    );
    if (
      !token.open_id ||
      token.open_id.startsWith('public:') ||
      profile.open_id !== token.open_id
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.openIdMismatch'),
      );
    const data = {
      connectionType: TikTokConnectionType.OAUTH,
      unionId: profile.union_id,
      displayName: profile.display_name || 'Tài khoản TikTok',
      avatarUrl: profile.avatar_url,
      accessToken: this.encryption.encrypt(token.access_token),
      refreshToken: this.encryption.encrypt(token.refresh_token),
      accessExpiresAt: new Date(Date.now() + token.expires_in * 1000),
      refreshExpiresAt: new Date(Date.now() + token.refresh_expires_in * 1000),
      scopes,
      connectedById: userId,
    };
    const existing = await this.prisma.tikTokAccount.findUnique({
      where: { openId: token.open_id },
    });
    if (
      existing &&
      (existing.connectionType !== TikTokConnectionType.OAUTH ||
        existing.connectedById !== userId ||
        (existing.orgId && existing.orgId !== orgId))
    ) {
      throw new ConflictException(
        'Kênh TikTok này đã liên kết với tài khoản hoặc tổ chức khác.',
      );
    }
    const account = existing
      ? await this.prisma.tikTokAccount.update({
          where: {
            id: existing.id,
            connectionType: TikTokConnectionType.OAUTH,
            connectedById: userId,
            orgId: existing.orgId,
          },
          data: { ...data, orgId },
        })
      : await this.prisma.tikTokAccount.create({
          data: { openId: token.open_id, ...data, orgId },
        });
    // A failed initial pull must not discard a successfully connected credential.
    await this.syncAccount(account.openId).catch(() => undefined);
    return publicAccount(await this.query.account(account.openId));
  }

  async syncAll() {
    const accounts = await this.prisma.tikTokAccount.findMany({
      select: { openId: true, displayName: true },
    });
    const failed: Array<{
      openId: string;
      displayName: string;
      error: string;
    }> = [];
    // Sequential accounts keep refresh traffic and provider rate limits bounded.
    for (const account of accounts) {
      try {
        await this.syncAccount(account.openId);
      } catch {
        failed.push({ ...account, error: 'sync_failed' });
      }
    }
    return { accounts: await this.query.accounts(), failed };
  }

  async disconnect(openId: string, user: AuthenticatedUser) {
    const pending = this.running.get(openId);
    if (pending) await pending.catch(() => undefined);
    const account = await this.query.account(openId, user);
    const revoked =
      account.connectionType === TikTokConnectionType.OAUTH &&
      account.accessToken
        ? await this.api.revoke(this.encryption.decrypt(account.accessToken))
        : true;
    await this.prisma.tikTokAccount.delete({ where: { id: account.id } });
    return {
      disconnected: true,
      revoked,
      warning: revoked
        ? null
        : 'Đã xóa dữ liệu cục bộ nhưng chưa xác nhận được việc thu hồi quyền trên TikTok. Bạn có thể gỡ ứng dụng trong phần quyền của TikTok.',
    };
  }

  syncAccount(openId: string): Promise<void> {
    const pending = this.running.get(openId);
    if (pending) return pending;
    const operation = this.performSync(openId).finally(() =>
      this.running.delete(openId),
    );
    this.running.set(openId, operation);
    return operation;
  }

  async postingAccess(openId: string) {
    const account = await this.query.account(openId);
    if (!scopesOf(account).includes('video.publish'))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.noPublishPermission'),
      );
    return { account, token: await this.accessToken(account) };
  }

  private async accessToken(account: TikTokAccount) {
    if (
      account.connectionType !== TikTokConnectionType.OAUTH ||
      !account.accessToken ||
      !account.refreshToken ||
      !account.accessExpiresAt ||
      !account.refreshExpiresAt
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.publicChannelNoOauth'),
      );
    if (account.accessExpiresAt.getTime() > Date.now() + 300_000)
      return this.encryption.decrypt(account.accessToken);
    if (account.refreshExpiresAt.getTime() <= Date.now())
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.tokenExpired'),
      );
    const token = await this.api.token({
      refresh_token: this.encryption.decrypt(account.refreshToken),
    });
    if (token.open_id !== account.openId)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.openIdMismatch'),
      );
    const updated = await this.prisma.tikTokAccount.updateMany({
      where: { id: account.id, accessToken: account.accessToken },
      data: {
        accessToken: this.encryption.encrypt(token.access_token),
        refreshToken: this.encryption.encrypt(token.refresh_token),
        accessExpiresAt: new Date(Date.now() + token.expires_in * 1000),
        refreshExpiresAt: new Date(
          Date.now() + token.refresh_expires_in * 1000,
        ),
        scopes: token.scope
          .split(',')
          .map((scope) => scope.trim())
          .filter(Boolean),
      },
    });
    // OAuth reconnect may have installed a newer credential while refresh was in flight.
    if (updated.count) return token.access_token;
    const latestToken = (await this.query.account(account.openId)).accessToken;
    if (!latestToken)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.tokenNoLongerAvailable'),
      );
    return this.encryption.decrypt(latestToken);
  }

  private async performSync(openId: string) {
    let account = await this.query.account(openId);
    if (account.connectionType === TikTokConnectionType.PUBLIC_CRAWL) {
      await this.publicChannels.syncAccount(openId);
      return;
    }
    const errors: string[] = [];
    let completed = 0;
    let truncated = false;
    try {
      const token = await this.accessToken(account);
      account = await this.query.account(openId);
      const scopes = scopesOf(account);
      try {
        const profile = await this.api.profile(
          token,
          scopes.includes('user.info.stats'),
        );
        if (profile.open_id !== account.openId)
          throw new Error('open_id_mismatch');
        const capturedAt = new Date();
        await this.prisma.$transaction(async (tx) => {
          await tx.tikTokAccount.update({
            where: { id: account.id },
            data: {
              displayName: profile.display_name,
              unionId: profile.union_id,
              avatarUrl: profile.avatar_url,
              followerCount: count(profile.follower_count),
              followingCount: count(profile.following_count),
              likesCount: count(profile.likes_count),
              videoCount: count(profile.video_count),
            },
          });
          if (profile.follower_count !== undefined) {
            const date = vietnamSnapshotDate(capturedAt);
            const data = {
              followerCount: BigInt(profile.follower_count),
              capturedAt,
            };
            await tx.tikTokFollowerSnapshot.upsert({
              where: { accountId_date: { accountId: account.id, date } },
              create: { accountId: account.id, date, ...data },
              update: data,
            });
          }
        });
        completed += 1;
      } catch {
        errors.push('Không thể cập nhật hồ sơ hoặc thống kê tài khoản TikTok.');
      }

      if (scopes.includes('video.list')) {
        let savedPages = 0;
        try {
          let cursor: number | undefined;
          const seen = new Set<number>();
          const maxPages = this.config.get<number>('tiktok.maxPages') ?? 100;
          for (let page = 0; page < maxPages; page += 1) {
            const result = await this.api.videos(token, cursor);
            const capturedAt = new Date();
            const date = vietnamSnapshotDate(capturedAt);
            await this.prisma.$transaction(async (tx) => {
              await Promise.all(
                result.videos.map(async (video) => {
                  const data = this.videoData(video);
                  const saved = await tx.tikTokVideo.upsert({
                    where: {
                      accountId_videoId: {
                        accountId: account.id,
                        videoId: video.id,
                      },
                    },
                    create: {
                      accountId: account.id,
                      videoId: video.id,
                      ...data,
                    },
                    update: data,
                  });
                  await tx.tikTokVideoMetricSnapshot.upsert({
                    where: { videoId_date: { videoId: saved.id, date } },
                    create: {
                      accountId: account.id,
                      videoId: saved.id,
                      date,
                      views: count(video.view_count),
                      likes: count(video.like_count),
                      comments: count(video.comment_count),
                      shares: count(video.share_count),
                      capturedAt,
                    },
                    update: {
                      views: count(video.view_count),
                      likes: count(video.like_count),
                      comments: count(video.comment_count),
                      shares: count(video.share_count),
                      capturedAt,
                    },
                  });
                }),
              );
            });
            savedPages += 1;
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
          completed += 1;
        } catch {
          if (savedPages > 0) completed += 1;
          truncated = true;
          errors.push(
            'Không thể cập nhật toàn bộ video TikTok; dữ liệu đã lưu vẫn được giữ nguyên.',
          );
        }
      } else {
        errors.push(
          'Tài khoản chưa cấp quyền video.list; cần kết nối lại để đồng bộ video.',
        );
      }
    } catch {
      errors.push(
        'Không thể xác thực TikTok. Vui lòng kiểm tra hoặc kết nối lại tài khoản.',
      );
    }

    if (truncated && !errors.length)
      errors.push('Đồng bộ video chưa đầy đủ do giới hạn phân trang.');

    await this.prisma.tikTokAccount.update({
      where: { id: account.id },
      data: {
        lastSyncStatus: errors.length
          ? completed
            ? 'PARTIAL'
            : 'FAILED'
          : 'SUCCESS',
        lastSyncError: errors.length ? errors.join(' ') : null,
        syncTruncated: truncated,
        // A partial profile or video pull must not advance the last successful sync.
        ...(!errors.length && completed ? { lastSyncedAt: new Date() } : {}),
      },
    });
    if (errors.length) throw new BadRequestException(errors.join(' '));
  }

  private videoData(video: ProviderVideo) {
    return {
      title: video.title,
      description: video.video_description,
      shareUrl: video.share_url,
      coverImageUrl: video.cover_image_url,
      embedLink: video.embed_link,
      publishedAt:
        video.create_time === undefined
          ? undefined
          : new Date(video.create_time * 1000),
      duration: video.duration,
      height: video.height,
      width: video.width,
      isAigc: video.is_aigc,
      views: count(video.view_count),
      likes: count(video.like_count),
      comments: count(video.comment_count),
      shares: count(video.share_count),
      syncedAt: new Date(),
    };
  }
}
