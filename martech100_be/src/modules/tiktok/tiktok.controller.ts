import { channelScope } from '../../common/channel-scope';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Delete,
  Get,
  Headers,
  Post,
  Put,
  Query,
  Body,
  Param,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { TikTokApiService } from './tiktok-api.service';
import { publicAccount, TikTokQueryService } from './tiktok-query.service';
import { TikTokSyncService } from './tiktok-sync.service';
import { TikTokCommentsService } from './tiktok-comments.service';
import { TikTokBusinessApiService } from './tiktok-business-api.service';
import { TikTokBusinessCommentsService } from './tiktok-business-comments.service';
import { TikTokPublicCommentsService } from './tiktok-public-comments.service';
import { TikTokPublishingService } from './tiktok-publishing.service';
import { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TikTokPublicChannelService } from './tiktok-public-channel.service';
import { TikTokSessionTokenService } from './tiktok-session-token.service';
import { I18nContext } from 'nestjs-i18n';

class MarketingQuery {
  @IsOptional() @Type(() => Number) @IsIn([7, 30, 90, 365]) days: number = 30;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @MaxLength(36) adminId?: string;
}
class GrowthQuery extends MarketingQuery {}
class VideosQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  cursor: number = 0;
}
class AllVideosQuery extends VideosQuery {
  @IsOptional() @IsString() @MaxLength(128) account?: string;
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsIn(['VIDEO', 'PHOTO']) contentType?: 'VIDEO' | 'PHOTO';
  @IsOptional() @IsIn(['POST', 'STORY']) sourceType?: 'POST' | 'STORY';
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) minViews?: number;
  @IsOptional()
  @IsIn([
    'newest',
    'oldest',
    'views',
    'engagement',
    'likes',
    'comments',
    'shares',
  ])
  sort:
    | 'newest'
    | 'oldest'
    | 'views'
    | 'engagement'
    | 'likes'
    | 'comments'
    | 'shares' = 'newest';
}
class CallbackQuery {
  @IsString() @MaxLength(256) state: string;
  @IsString() @MaxLength(4096) code: string;
}
class SyncBody {
  @IsOptional() @IsString() @MaxLength(128) openId?: string;
  @IsOptional() @IsString() @MaxLength(36) adminId?: string;
}
type BulkSyncJobStatus = 'running' | 'completed' | 'partial' | 'failed';
type BulkSyncJob = {
  id: string;
  key: string;
  status: BulkSyncJobStatus;
  total: number;
  completed: number;
  succeeded: number;
  currentAccount: string | null;
  failed: Array<{ openId: string; displayName: string }>;
  startedAt: Date;
  finishedAt: Date | null;
};
class ConnectionBody {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(36) orgId?: string;
}
class ConnectPublicChannelBody extends ConnectionBody {
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  channelUrl: string;
}
class CommentsQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  cursor: number = 0;
}
class ArtworkQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  index?: number;
}
class ImportedCommentDto {
  @IsString() @MinLength(1) @MaxLength(128) commentId: string;
  @IsString() @MaxLength(10_000) text: string;
  @IsOptional() @IsString() @MaxLength(2048) imageUrl?: string;
  @IsOptional() @IsString() @MaxLength(128) parentCommentId?: string;
  @IsOptional() @IsString() @MaxLength(255) username?: string;
  @IsOptional() @IsString() @MaxLength(255) displayName?: string;
  @IsOptional() @IsISO8601() createdAt?: string;
  @IsOptional() @IsInt() @Min(0) likes?: number;
  @IsOptional() @IsInt() @Min(0) replies?: number;
  @IsOptional() @IsIn(['PUBLIC', 'HIDDEN']) status?: string;
}
class ImportCommentsBody {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ImportedCommentDto)
  comments: ImportedCommentDto[];
}
class ReplyCommentBody {
  @IsString() @MinLength(1) @MaxLength(150) @Matches(/\S/) text: string;
}
class BusinessStartBody {
  @IsString() @MinLength(1) @MaxLength(128) openId: string;
}
class ManualTikTokTokenBody {
  @IsString()
  @MinLength(16)
  @MaxLength(4096)
  @Matches(/^\S+$/, { message: 'msToken không được chứa khoảng trắng.' })
  msToken: string;
}
class BusinessCallbackQuery {
  @IsString() @MaxLength(256) state: string;
  @IsOptional() @IsString() @MaxLength(4096) auth_code?: string;
  @IsOptional() @IsString() @MaxLength(4096) code?: string;
}

class StartPostBody {
  @IsString() @MinLength(1) @MaxLength(128) openId: string;
  @IsString() @MinLength(1) @MaxLength(255) fileName: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000_000) fileSize: number;
  @IsIn(['video/mp4', 'video/quicktime', 'video/webm']) mimeType: string;
  @Type(() => Number) @IsNumber() @Min(0.001) durationSec: number;
  @IsString() @MinLength(1) @MaxLength(2200) title: string;
  @IsIn([
    'PUBLIC_TO_EVERYONE',
    'MUTUAL_FOLLOW_FRIENDS',
    'FOLLOWER_OF_CREATOR',
    'SELF_ONLY',
  ])
  privacyLevel: string;
  @IsIn([true, false]) allowComment: boolean;
  @IsIn([true, false]) allowDuet: boolean;
  @IsIn([true, false]) allowStitch: boolean;
  @IsIn([true, false]) brandOrganic: boolean;
  @IsIn([true, false]) brandContent: boolean;
  @IsIn([true, false]) isAigc: boolean;
  @IsIn([true]) consent: boolean;
}

@UseGuards(RolesGuard)
@Roles(UserRole.admin)
@Controller('tiktok')
export class TikTokController {
  private readonly bulkSyncJobs = new Map<string, BulkSyncJob>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: TikTokApiService,
    private readonly query: TikTokQueryService,
    private readonly sync: TikTokSyncService,
    private readonly comments: TikTokCommentsService,
    private readonly businessApi: TikTokBusinessApiService,
    private readonly businessComments: TikTokBusinessCommentsService,
    private readonly publicComments: TikTokPublicCommentsService,
    private readonly publicChannels: TikTokPublicChannelService,
    private readonly publishing: TikTokPublishingService,
    private readonly sessionToken: TikTokSessionTokenService,
  ) {}

  private bulkSyncKey(user: AuthenticatedUser, adminId?: string) {
    const scope = channelScope.getStore();
    return scope ? JSON.stringify([scope.orgId, user.id, scope.ids]) : `${user.id}:${adminId ?? 'all'}`;
  }

  private publicBulkSyncJob(job: BulkSyncJob) {
    return {
      id: job.id,
      status: job.status,
      total: job.total,
      completed: job.completed,
      succeeded: job.succeeded,
      currentAccount: job.currentAccount,
      failed: job.failed,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
    };
  }

  private async runBulkSync(
    job: BulkSyncJob,
    accounts: Array<{ openId: string; displayName: string }>,
  ) {
    try {
      for (const account of accounts) {
        job.currentAccount = account.displayName;
        try {
          await this.sync.syncAccount(account.openId);
          const status = await this.businessComments.status(account.openId);
          if (status.authorized)
            await this.businessComments.syncAccount(account.openId);
          job.succeeded += 1;
        } catch {
          job.failed.push(account);
        } finally {
          job.completed += 1;
        }
      }
      job.status = job.failed.length ? 'partial' : 'completed';
    } catch {
      job.status = 'failed';
    } finally {
      job.currentAccount = null;
      job.finishedAt = new Date();
    }
  }

  @Get('accounts/:openId/posting/creator-info') creatorInfo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
  ) {
    return this.publishing.creatorInfo(openId, user);
  }
  @Get('posts') posts(@CurrentUser() user: AuthenticatedUser) {
    return this.publishing.jobs(user);
  }
  @Post('posts') createPost(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: StartPostBody,
  ) {
    return this.publishing.start(body, user);
  }
  @Post('posts/:jobId/resume') resumePost(
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
  ) {
    return this.publishing.prepareResume(jobId, user);
  }
  @Put('posts/:jobId/chunks/:index') uploadPostChunk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
    @Param('index') index: string,
    @Headers('content-length') contentLength: string,
    @Req() request: Request,
  ) {
    return this.publishing.uploadChunk(
      jobId,
      Number(index),
      Number(contentLength),
      request,
      user,
    );
  }
  @Post('posts/:jobId/status') postStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('jobId') jobId: string,
  ) {
    return this.publishing.refreshStatus(jobId, user);
  }

  @McpScope('tiktok:read')
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts')
  async accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('adminId') adminId?: string,
  ) {
    return {
      configured: this.api.isConfigured(),
      publicCrawl: this.publicChannels.status(),
      accounts: await this.query.accounts(user, adminId),
      source: 'database',
    };
  }
  @Get('session-token') sessionTokenStatus() {
    return this.sessionToken.configurationStatus();
  }
  @Put('session-token/manual') saveManualSessionToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ManualTikTokTokenBody,
  ) {
    return this.sessionToken.saveManualToken(body.msToken, user.id);
  }
  @Delete('session-token/manual') removeManualSessionToken() {
    return this.sessionToken.removeManualToken();
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('videos')
  videosAcrossAccounts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AllVideosQuery,
  ) {
    return this.query.allVideos(user, {
      cursor: query.cursor,
      accountOpenId: query.account,
      query: query.q,
      contentType: query.contentType,
      sourceType: query.sourceType,
      from: query.from,
      to: query.to,
      minViews: query.minViews,
      sort: query.sort,
    });
  }
  private async connectionOrg(userId: string, orgId?: string) {
    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId, ...(orgId ? { orgId } : {}) },
      select: { orgId: true },
      take: 2,
    });
    if (memberships.length !== 1)
      throw new ForbiddenException(
        'Vui lòng chọn một tổ chức bạn đang tham gia trước khi kết nối TikTok.',
      );
    return memberships[0].orgId;
  }

  @Roles(UserRole.admin, UserRole.member)
  @Post('public-accounts')
  async connectPublicAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ConnectPublicChannelBody,
  ) {
    return {
      connected: true,
      account: await this.publicChannels.connect(
        body.channelUrl,
        user,
        await this.connectionOrg(user.id, body.orgId),
      ),
    };
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId')
  async account(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
  ) {
    return publicAccount(await this.query.account(openId, user));
  }
  @Delete('accounts/:openId') disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
  ) {
    return this.sync.disconnect(openId, user);
  }
  @McpScope('tiktok:read')
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId/videos')
  videos(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Query() query: VideosQuery,
  ) {
    return this.query.videos(openId, user, query.cursor);
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId/videos/:videoId/media')
  async videoMedia(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Headers('range') range: string | undefined,
    @Res() response: Response,
  ) {
    let record = await this.query.video(openId, videoId, user);
    if (
      user.role === UserRole.admin &&
      record.account.connectionType === 'PUBLIC_CRAWL' &&
      !record.video.playUrl
    ) {
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
    }
    let upstream = await this.fetchTikTokMedia(record.video.playUrl, range);
    if (
      user.role === UserRole.admin &&
      record.account.connectionType === 'PUBLIC_CRAWL' &&
      [401, 403, 404].includes(upstream.status)
    ) {
      upstream.body?.cancel().catch(() => undefined);
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
      upstream = await this.fetchTikTokMedia(record.video.playUrl, range);
    }
    if (!upstream.ok || !upstream.body)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.playbackNotAllowedResync'),
      );
    response.status(upstream.status);
    for (const header of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ]) {
      const value = upstream.headers.get(header);
      if (value) response.setHeader(header, value);
    }
    response.setHeader('Cache-Control', 'private, no-store');
    Readable.fromWeb(
      upstream.body as Parameters<typeof Readable.fromWeb>[0],
    ).pipe(response);
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId/videos/:videoId/artwork')
  async contentArtwork(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Query() query: ArtworkQuery,
    @Res() response: Response,
  ) {
    let record = await this.query.video(openId, videoId, user);
    const artworkUrl = () => {
      const imageUrls = Array.isArray(record.video.imageUrls)
        ? record.video.imageUrls.filter(
            (url): url is string => typeof url === 'string',
          )
        : [];
      return query.index === undefined
        ? record.video.coverImageUrl
        : (imageUrls[query.index] ?? null);
    };
    const artworkNeedsRefresh = () => {
      const url = artworkUrl();
      if (!url) return true;
      try {
        const expires = Number(new URL(url).searchParams.get('x-expires'));
        return (
          Number.isFinite(expires) && expires * 1000 <= Date.now() + 60_000
        );
      } catch {
        return false;
      }
    };
    if (user.role === UserRole.admin && artworkNeedsRefresh()) {
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
    }
    let upstream = await this.fetchTikTokMedia(artworkUrl());
    if (
      user.role === UserRole.admin &&
      [401, 403, 404].includes(upstream.status)
    ) {
      upstream.body?.cancel().catch(() => undefined);
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
      upstream = await this.fetchTikTokMedia(artworkUrl());
    }
    if (!upstream.ok || !upstream.body)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.coverDownloadNotAllowed'),
      );
    response.status(upstream.status);
    for (const header of ['content-type', 'content-length']) {
      const value = upstream.headers.get(header);
      if (value) response.setHeader(header, value);
    }
    response.setHeader('Cache-Control', 'private, max-age=300');
    Readable.fromWeb(
      upstream.body as Parameters<typeof Readable.fromWeb>[0],
    ).pipe(response);
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId/videos/:videoId/music')
  async contentMusic(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Headers('range') range: string | undefined,
    @Res() response: Response,
  ) {
    let record = await this.query.video(openId, videoId, user);
    if (
      user.role === UserRole.admin &&
      record.account.connectionType === 'PUBLIC_CRAWL' &&
      !record.video.musicUrl
    ) {
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
    }
    let upstream = await this.fetchTikTokMedia(record.video.musicUrl, range);
    if (
      user.role === UserRole.admin &&
      record.account.connectionType === 'PUBLIC_CRAWL' &&
      [401, 403, 404].includes(upstream.status)
    ) {
      upstream.body?.cancel().catch(() => undefined);
      await this.sync.syncAccount(openId);
      record = await this.query.video(openId, videoId, user);
      upstream = await this.fetchTikTokMedia(record.video.musicUrl, range);
    }
    if (!upstream.ok || !upstream.body)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.musicPlaybackNotAllowed'),
      );
    response.status(upstream.status);
    for (const header of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ]) {
      const value = upstream.headers.get(header);
      if (value) response.setHeader(header, value);
    }
    response.setHeader('Cache-Control', 'private, no-store');
    Readable.fromWeb(
      upstream.body as Parameters<typeof Readable.fromWeb>[0],
    ).pipe(response);
  }
  @McpScope('tiktok:read')
  @Roles(UserRole.admin, UserRole.member)
  @Get('hub-summary')
  hubSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.query.getHubSummary(user);
  }

  @Roles(UserRole.admin, UserRole.member)
  @Get('marketing')
  marketing(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: MarketingQuery,
  ) {
    return this.query.marketing(
      user,
      query.days,
      query.from,
      query.to,
      query.adminId,
    );
  }
  @Roles(UserRole.admin, UserRole.member)
  @Get('growth')
  growth(@CurrentUser() user: AuthenticatedUser, @Query() query: GrowthQuery) {
    return this.query.growth(
      user,
      query.days,
      query.from,
      query.to,
      query.adminId,
    );
  }
  @McpScope('tiktok:read')
  @Roles(UserRole.admin, UserRole.member)
  @Get('accounts/:openId/videos/:videoId/comments')
  async listComments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Query() query: CommentsQuery,
  ) {
    await this.query.account(openId, user);
    return this.comments.list(openId, videoId, query.cursor);
  }
  @Post('accounts/:openId/videos/:videoId/comments/import')
  async importComments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Body() body: ImportCommentsBody,
  ) {
    await this.query.account(openId, user);
    return this.comments.import(openId, videoId, body.comments);
  }
  @Roles(UserRole.admin, UserRole.member)
  @Post('accounts/:openId/videos/:videoId/comments/sync-public')
  async syncPublicComments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
  ) {
    await this.query.video(openId, videoId, user);
    return this.publicComments.syncVideo(openId, videoId);
  }
  @Post('accounts/:openId/videos/:videoId/comments/:commentId/replies')
  async replyComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Body() body: ReplyCommentBody,
  ) {
    await this.query.account(openId, user);
    return this.businessComments.reply(
      openId,
      videoId,
      commentId,
      body.text.trim(),
    );
  }
  @Get('accounts/:openId/comments/status') async commentSyncStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
  ) {
    await this.query.account(openId, user);
    return {
      ...(await this.businessComments.status(openId)),
      publicReader: this.publicComments.status(),
    };
  }
  @Post('accounts/:openId/comments/sync') async syncComments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('openId') openId: string,
  ) {
    await this.query.account(openId, user);
    return this.businessComments.syncAccount(openId);
  }
  @Post('business/oauth/start') async startBusiness(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: BusinessStartBody,
  ) {
    const account = await this.query.account(body.openId, user);
    const state = randomBytes(32).toString('base64url');
    const authorizationUrl = this.businessApi.authorizationUrl(state);
    await this.prisma.tikTokBusinessOAuthState.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await this.prisma.tikTokBusinessOAuthState.create({
      data: {
        stateHash: createHash('sha256').update(state).digest('hex'),
        accountId: account.id,
        userId: user.id,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    return { authorizationUrl };
  }
  @Public() @Roles() @Get('business/oauth/callback') async businessCallback(
    @Query() query: BusinessCallbackQuery,
  ) {
    const authCode = query.auth_code || query.code;
    if (!authCode)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.businessNoAuthCode'),
      );
    const stateHash = createHash('sha256').update(query.state).digest('hex');
    const state = await this.prisma.tikTokBusinessOAuthState.findUnique({
      where: { stateHash },
    });
    const consumed = await this.prisma.tikTokBusinessOAuthState.deleteMany({
      where: { stateHash, expiresAt: { gt: new Date() } },
    });
    if (!state || consumed.count !== 1)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.businessInvalidOauthState'),
      );
    return this.businessComments.connect(state.accountId, authCode);
  }
  @Roles(UserRole.admin, UserRole.member)
  @Post('sync') async synchronize(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: SyncBody,
  ) {
    const orgOnly = user.role !== UserRole.admin;
    if (orgOnly && (!body.openId || body.adminId || user.delegated)) {
      throw new ForbiddenException();
    }
    if (body.openId) {
      const account = await this.query.account(body.openId, user);
      if (orgOnly) {
        if (!account.orgId || account.connectionType !== 'OAUTH') {
          throw new ForbiddenException();
        }
        const membership = await this.prisma.organizationMember.findUnique({
          where: { orgId_userId: { orgId: account.orgId, userId: user.id } },
          select: { role: true },
        });
        if (membership?.role !== 'ADMIN') throw new ForbiddenException();
      }
      await this.sync.syncAccount(body.openId);
      const commentSync = await this.businessComments.status(body.openId);
      if (commentSync.authorized)
        await this.businessComments
          .syncAccount(body.openId)
          .catch(() => undefined);
      return {
        accounts: await this.query.accounts(user),
        failed: [],
        commentSync: await this.businessComments.status(body.openId),
      };
    }
    const key = this.bulkSyncKey(user, body.adminId);
    const running = this.bulkSyncJobs.get(key);
    if (running?.status === 'running')
      return {
        accepted: true,
        reused: true,
        job: this.publicBulkSyncJob(running),
      };
    const accounts = await this.query.accounts(user, body.adminId);
    const job: BulkSyncJob = {
      id: randomBytes(12).toString('hex'),
      key,
      status: 'running',
      total: accounts.length,
      completed: 0,
      succeeded: 0,
      currentAccount: null,
      failed: [],
      startedAt: new Date(),
      finishedAt: null,
    };
    this.bulkSyncJobs.set(key, job);
    if (!accounts.length) {
      job.status = 'completed';
      job.finishedAt = new Date();
    } else {
      void this.runBulkSync(job, accounts);
    }
    return {
      accepted: true,
      reused: false,
      job: this.publicBulkSyncJob(job),
    };
  }

  @Get('sync/status') bulkSyncStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Query('adminId') adminId?: string,
  ) {
    const job = this.bulkSyncJobs.get(this.bulkSyncKey(user, adminId));
    return job
      ? { job: this.publicBulkSyncJob(job) }
      : { job: null, status: 'idle' };
  }

  @Roles(UserRole.admin, UserRole.member)
  @Post('oauth/start')
  async start(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ConnectionBody,
  ) {
    const orgId = await this.connectionOrg(user.id, body?.orgId);
    const state = randomBytes(32).toString('base64url');
    const authorizationUrl = this.api.authorizationUrl(state);
    await this.prisma.tikTokOAuthState.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await this.prisma.tikTokOAuthState.create({
      data: {
        stateHash: createHash('sha256').update(state).digest('hex'),
        userId: user.id,
        orgId,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    return { authorizationUrl };
  }

  private async fetchTikTokMedia(playUrl: string | null, range?: string) {
    if (!playUrl)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.contentNoSourceResync'),
      );
    let parsed: URL;
    try {
      parsed = new URL(playUrl);
    } catch {
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.invalidPlaybackSource'),
      );
    }
    const hostname = parsed.hostname.toLowerCase();
    const usCdn = hostname.endsWith('.tiktokcdn-us.com');
    const trustedHostname =
      usCdn ||
      hostname === 'tiktok.com' ||
      hostname.endsWith('.tiktok.com') ||
      hostname === 'tiktokcdn.com' ||
      hostname.endsWith('.tiktokcdn.com');
    if (
      parsed.protocol !== 'https:' ||
      !trustedHostname ||
      parsed.port ||
      parsed.username ||
      parsed.password
    )
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.invalidPlaybackSource') ??
          'Invalid TikTok media URL',
      );
    // US CDN artwork uses a signed URL and needs no TikTok session cookie.
    const session = usCdn ? null : await this.sessionToken.token();
    const msToken = session?.value;
    return fetch(parsed, {
      redirect: usCdn ? 'error' : 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
        Referer: 'https://www.tiktok.com/',
        ...(range ? { Range: range } : {}),
        ...(msToken ? { Cookie: `msToken=${msToken}` } : {}),
      },
      signal: AbortSignal.timeout(30_000),
    });
  }

  @Public() @Roles() @Get('oauth/callback') async callback(
    @Query() query: CallbackQuery,
  ) {
    const stateHash = createHash('sha256').update(query.state).digest('hex');
    const state = await this.prisma.tikTokOAuthState.findUnique({
      where: { stateHash },
    });
    const consumed = await this.prisma.tikTokOAuthState.deleteMany({
      where: { stateHash, expiresAt: { gt: new Date() } },
    });
    if (!state || consumed.count !== 1)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.invalidOauthState'),
      );
    const account = await this.sync.connect(
      query.code,
      state.userId,
      await this.connectionOrg(state.userId, state.orgId ?? undefined),
    );
    return { connected: true, account: account.displayName };
  }
}
