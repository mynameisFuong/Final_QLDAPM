import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { AddYouTubeChannelDto } from './dto/add-youtube-channel.dto';
import { UploadYouTubeVideoDto } from './dto/upload-youtube-video.dto';
import { YouTubeService } from './youtube.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { YouTubeAnalyticsService } from './youtube-analytics.service';
import { YouTubeCommentsService } from './youtube-comments.service';
import {
  MAX_UPLOAD_BYTES,
  UploadVideoFile,
  YouTubeUploadService,
} from './youtube-upload.service';

@Controller('youtube')
export class YouTubeController {
  constructor(
    private readonly youtube: YouTubeService,
    private readonly oauth: YouTubeOAuthService,
    private readonly uploadService: YouTubeUploadService,
    private readonly analytics: YouTubeAnalyticsService,
    private readonly comments: YouTubeCommentsService,
  ) {}

  @Get('oauth/status')
  oauthStatus() {
    return this.oauth.getStatus();
  }

  @Get('oauth/authorize-url')
  authorizeUrl(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.createAuthorizationUrl(user.id);
  }

  @Public()
  @Get('oauth/callback')
  async oauthCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() response: Response,
  ) {
    try {
      if (error) {
        await this.oauth.handleDenied(state ?? '');
        return response.redirect(302, this.oauth.resultUrl('error', 'denied'));
      }
      await this.oauth.handleCallback(code ?? '', state ?? '');
      return response.redirect(302, this.oauth.resultUrl('connected'));
    } catch {
      return response.redirect(
        302,
        this.oauth.resultUrl('error', 'oauth_failed'),
      );
    }
  }

  @McpScope('youtube:read')
  @Get('channels')
  listChannels(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
  ) {
    return this.youtube.listChannels(user.id, page, selectedMcpOrg(user));
  }

  @Get('connections')
  listConnections(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
  ) {
    return this.oauth.listConnections(user.id, page);
  }

  @Delete('connections/:channelId')
  disconnectChannel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
  ) {
    return this.oauth.disconnectChannel(user.id, channelId);
  }

  @Delete('connections/:channelId/data')
  deleteChannelData(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
  ) {
    return this.oauth.deleteChannelData(user.id, channelId);
  }

  @Get('channels/options')
  channelOptions(@Query('q') query?: string) {
    return this.youtube.channelOptions(query);
  }

  @Get('overview/activity')
  overviewActivity(
    @Query('recentPage') recentPage?: string,
    @Query('rankingPage') rankingPage?: string,
  ) {
    return this.youtube.overviewActivity(recentPage, rankingPage);
  }

  @Get('videos')
  listAllVideos(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('channelId') channelId?: string,
    @Query('type') type?: string,
    @Query('sort') sort?: string,
    @Query('q') query?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('minViews') minViews?: string,
  ) {
    return this.youtube.listVideos(
      channelId,
      page,
      type,
      sort,
      query,
      user.id,
      dateFrom,
      dateTo,
      minViews,
    );
  }

  @Get('growth')
  growth(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.youtube.getGrowth(user.id, from, to);
  }

  @Post('sync')
  syncAll(@CurrentUser() user: AuthenticatedUser) {
    return this.youtube.syncAllChannels(user.id);
  }

  @Get('analytics')
  aggregateAnalytics(
    @CurrentUser() user: AuthenticatedUser,
    @Query('channelId') channelId?: string,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.getReport(
      user.id,
      channelId?.trim() || 'all',
      days,
      from,
      to,
    );
  }

  @Post('channels')
  addChannel(@Body() dto: AddYouTubeChannelDto) {
    return this.youtube.addChannel(dto.channelId);
  }

  @McpScope('youtube:read')
  @Get('channels/:channelId/videos')
  listVideos(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
    @Query('page') page?: string,
  ) {
    return this.youtube.listVideos(
      channelId,
      page,
      undefined,
      undefined,
      undefined,
      user.id,
    );
  }

  @Get('channels/:channelId/analytics')
  channelAnalytics(
    @Param('channelId') channelId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.getReport(user.id, channelId, days, from, to);
  }

  @Post('channels/:channelId/analytics/sync')
  syncChannelAnalytics(
    @Param('channelId') channelId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
  ) {
    return this.analytics.syncReport(
      user.id,
      channelId,
      days === 'all' ? 'all' : 90,
    );
  }

  @Get('channels/:channelId/videos/:videoId/comments')
  listComments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
    @Param('videoId') videoId: string,
    @Query('pageToken') pageToken?: string,
  ) {
    return this.comments.list(user.id, channelId, videoId, pageToken);
  }

  @Get('channels/:channelId/videos/:videoId/comments/:commentId/replies')
  listReplies(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Query('pageToken') pageToken?: string,
  ) {
    return this.comments.replies(
      user.id,
      channelId,
      videoId,
      commentId,
      pageToken,
    );
  }

  @Post('channels/:channelId/videos/:videoId/comments/:commentId/replies')
  replyComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channelId') channelId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Body('text') text: string,
  ) {
    return this.comments.reply(user.id, channelId, videoId, commentId, text);
  }

  @Post('channels/:channelId/sync')
  syncChannel(
    @Param('channelId') channelId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.youtube.syncChannel(channelId, user.id);
  }

  @Post('channels/:channelId/upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }),
  )
  uploadVideo(
    @Param('channelId') channelId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() fields: UploadYouTubeVideoDto,
    @UploadedFile() file?: UploadVideoFile,
  ) {
    return this.uploadService.upload(user.id, channelId, fields, file);
  }
}
