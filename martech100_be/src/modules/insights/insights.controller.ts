import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InsightSyncScope } from '@prisma/client';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import { CrmAccessService } from '../crm/crm-access.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { InsightRangeDto } from './dto/insight-range.dto';
import { ListAllPostsDto } from './dto/list-all-posts.dto';
import { ListRawMetricsDto } from './dto/list-raw-metrics.dto';
import { ListSyncLogsDto } from './dto/list-sync-logs.dto';
import { ListTopPostsDto } from './dto/list-top-posts.dto';
import { ListVideosDto } from './dto/list-videos.dto';
import { SyncInsightsDto } from './dto/sync-insights.dto';
import { FbTokenService } from '../fb-token/fb-token.service';
import { InsightsAdsService } from './insights-ads.service';
import { InsightsQueryService } from './insights-query.service';
import { InsightsSyncService } from './insights-sync.service';

/**
 * Marketing insights for a page. Protected by the global JwtAuthGuard: any
 * signed-in user with access to the app can view any connected page's data
 * once it has been synced — visibility is not restricted to whoever
 * connected the Facebook account.
 *
 * `:pageId` accepts either our internal page row id or the Facebook page id.
 */
@Controller('insights')
export class InsightsController {
  constructor(
    private readonly queryService: InsightsQueryService,
    private readonly syncService: InsightsSyncService,
    private readonly adsService: InsightsAdsService,
    private readonly configService: ConfigService,
    private readonly fbTokenService: FbTokenService,
    private readonly access: CrmAccessService,
  ) {}

  private async pageScope(user: AuthenticatedUser) {
    const orgId = selectedMcpOrg(user);
    if (orgId === undefined) return undefined;
    return (await this.access.scope(user.id, undefined, orgId, true)).pageIds;
  }

  /** Every connected page, with its freshness. */
  @McpScope('reports:read')
  @Get('pages')
  async listPages(@CurrentUser() user: AuthenticatedUser) {
    return this.queryService.listPages(await this.pageScope(user));
  }

  /** Post counts across every connected page: all-time, today, last 7 days. */
  @Get('pages/posts-summary')
  getPostsSummary() {
    return this.queryService.getPostsSummary();
  }

  /** Homepage roll-up across every linked Page: totals, daily trend, leaderboard, recent posts. */
  @Get('hub-summary')
  getHubSummary(@Query() range: InsightRangeDto) {
    return this.queryService.getHubSummary(range);
  }

  @McpScope('reports:read')
  @Get('overview')
  async getPlatformOverview(
    @Query() range: InsightRangeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.queryService.getPlatformOverview(
      range,
      await this.pageScope(user),
    );
  }

  /** Posts across every connected page — sortable by reach/views/comments/etc, paginated. Backs `channels/posts`. */
  @Get('posts')
  listAllPosts(@Query() query: ListAllPostsDto) {
    return this.queryService.listAllPosts(query);
  }

  /**
   * The live KPI catalog: which KPIs exist, what they are called, and which
   * Graph metrics back them. Lets the frontend build its dashboard from the
   * backend's definitions instead of duplicating the metric list.
   */
  @McpScope('reports:read')
  @Get('metrics')
  describeMetrics() {
    return this.queryService.describeMetrics();
  }

  /** Every KPI total for the range, plus period-over-period change. */
  @McpScope('reports:read')
  @Get('pages/:pageId/overview')
  async getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId') pageId: string,
    @Query() range: InsightRangeDto,
  ) {
    return this.queryService.getOverview(
      pageId,
      range,
      await this.pageScope(user),
    );
  }

  /** Day-by-day series: reach, impressions, followers, engagement, inbox. */
  @McpScope('reports:read')
  @Get('pages/:pageId/daily')
  async getDaily(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId') pageId: string,
    @Query() range: InsightRangeDto,
  ) {
    await this.pageScope(user);
    return this.queryService.getDaily(pageId, range);
  }

  /** Top posts leaderboard; `sortBy` is any column of the post table. */
  @McpScope('reports:read')
  @Get('pages/:pageId/top-posts')
  async getTopPosts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId') pageId: string,
    @Query() query: ListTopPostsDto,
  ) {
    return this.queryService.getTopPosts(
      pageId,
      query,
      await this.pageScope(user),
    );
  }

  /** Video views and retention. */
  @Get('pages/:pageId/videos')
  getVideos(@Param('pageId') pageId: string, @Query() query: ListVideosDto) {
    return this.queryService.getVideos(pageId, query);
  }

  /** Negative sentiment: hides, reports, unlikes — totals and worst posts. */
  @Get('pages/:pageId/negative-feedback')
  getNegativeFeedback(
    @Param('pageId') pageId: string,
    @Query() range: InsightRangeDto,
  ) {
    return this.queryService.getNegativeFeedback(pageId, range);
  }

  /** Ad cost: spend, CPC, CPM, cost per message. */
  @Get('pages/:pageId/ads')
  getAds(@Param('pageId') pageId: string, @Query() range: InsightRangeDto) {
    return this.queryService.getAds(pageId, range);
  }

  /** Raw Graph datapoints, for a metric that has no KPI column yet. */
  @Get('pages/:pageId/raw-metrics')
  getRawMetrics(
    @Param('pageId') pageId: string,
    @Query() query: ListRawMetricsDto,
  ) {
    return this.queryService.getRawMetrics(pageId, query);
  }

  /** Recent sync runs for the page — what "last updated" is based on. */
  @Get('pages/:pageId/sync-logs')
  getSyncLogs(
    @Param('pageId') pageId: string,
    @Query() query: ListSyncLogsDto,
  ) {
    return this.queryService.getSyncLogs(pageId, query.limit);
  }

  /**
   * Runs a sync now for one page, on top of the cron schedule. Useful right
   * after connecting a page, when there is nothing to show yet.
   */
  @Post('pages/:pageId/sync')
  async sync(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId') pageId: string,
    @Body() dto: SyncInsightsDto,
  ) {
    // Refreshing the Page token first matters: the sync reads every metric
    // with that token, so a stale one fails the whole run.
    const page = dto.refreshToken
      ? await this.fbTokenService.refreshPageToken(user.id, pageId)
      : await this.queryService.findPageOrThrow(pageId);
    const range = this.queryService.resolveRange(dto);
    const adsEnabled = this.configService.get<boolean>('insights.adsEnabled');

    const requested = dto.scopes?.length
      ? dto.scopes
      : [
          InsightSyncScope.DAILY,
          InsightSyncScope.POSTS,
          InsightSyncScope.VIDEOS,
          InsightSyncScope.CONVERSATIONS,
          ...(adsEnabled ? [InsightSyncScope.ADS] : []),
        ];

    const graphScopes = requested.filter(
      (scope) => scope !== InsightSyncScope.ADS,
    );

    const result = graphScopes.length
      ? await this.syncService.syncPage(page, graphScopes, range.from, range.to)
      : null;

    // A manual sync covers the same scopes the cron's initial pass would —
    // mark it done so the nightly cron doesn't redo it as a full history pull.
    if (
      !page.initialSyncedAt &&
      result?.scopes.some((s) => s.status !== 'FAILED')
    ) {
      await this.queryService.markInitialSynced(page.id);
    }

    const ads = requested.includes(InsightSyncScope.ADS)
      ? await this.adsService.syncAds({
          since: range.from,
          until: range.to,
          userId: user.id,
          pageIds: [page.id],
        })
      : [];

    return {
      ...(result ?? { pageId: page.id, scopes: [] }),
      ads,
      tokenRefreshed: Boolean(dto.refreshToken),
    };
  }

  /**
   * Discovers the caller's ad accounts (needs the `ads_read` permission).
   * Nothing Ads-related is pulled until at least one account is stored.
   */
  @Post('ad-accounts/sync')
  syncAdAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.adsService.syncAdAccounts(user.id);
  }
}
