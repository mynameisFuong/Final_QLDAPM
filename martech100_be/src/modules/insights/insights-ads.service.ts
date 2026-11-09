import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InsightSyncScope, InsightSyncStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookService } from '../facebook/facebook.service';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import { DEFAULT_ADS_ACTION_TYPES } from './insight-metrics.catalog';
import { FbAdInsightRow } from './insights.types';
import { formatDate, safeRatio, toNumber, toUtcDate } from './insights.util';

interface AdsBucket {
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  messagingConversationsStarted: number;
  currency: string;
  actions: Record<string, number>;
}

export interface AdsSyncResult {
  userId: string;
  adAccounts: number;
  recordsWritten: number;
  status: InsightSyncStatus;
  message?: string;
}

/**
 * Optional Ads layer: spend, CPC and cost per message.
 *
 * The Marketing API has no "page" breakdown, so spend is attributed by asking
 * the account which page each ad promotes (`promoted_object.page_id`, falling
 * back to the creative's `object_story_spec.page_id`) and summing ad-level
 * daily rows per page. Everything here needs the `ads_read` permission and
 * stays switched off unless FB_INSIGHTS_ADS_ENABLED=true.
 */
@Injectable()
export class InsightsAdsService {
  private readonly logger = new Logger(InsightsAdsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fbGraph: FbGraphService,
    private readonly facebookService: FacebookService,
    private readonly configService: ConfigService,
  ) {}

  /** Discovers the user's ad accounts. Safe to call repeatedly. */
  async syncAdAccounts(userId: string): Promise<{ adAccounts: number }> {
    const userToken = await this.facebookService.getValidAccessToken(userId);
    const accounts = await this.fbGraph.getAdAccounts(userToken, userId);

    for (const account of accounts) {
      const data = {
        name: account.name ?? null,
        currency: account.currency ?? null,
        accountStatus: account.account_status ?? null,
        isActive: true,
      };
      await this.prisma.facebookAdAccount.upsert({
        where: {
          userId_adAccountId: { userId, adAccountId: account.account_id },
        },
        create: { userId, adAccountId: account.account_id, ...data },
        update: data,
      });
    }

    return { adAccounts: accounts.length };
  }

  /**
   * Pulls daily ad spend for every user that has ad accounts stored (or just
   * `userId`), attributes it to pages and writes `page_ads_insights`.
   */
  async syncAds(options: {
    since: Date;
    until: Date;
    userId?: string;
    pageIds?: string[];
  }): Promise<AdsSyncResult[]> {
    if (!this.configService.get<boolean>('insights.adsEnabled')) {
      this.logger.log('Ads insights are disabled (FB_INSIGHTS_ADS_ENABLED)');
      return [];
    }

    const accounts = await this.prisma.facebookAdAccount.findMany({
      where: {
        isActive: true,
        ...(options.userId ? { userId: options.userId } : {}),
      },
    });

    const byUser = new Map<string, typeof accounts>();
    for (const account of accounts) {
      byUser.set(account.userId, [
        ...(byUser.get(account.userId) ?? []),
        account,
      ]);
    }

    const results: AdsSyncResult[] = [];

    for (const [userId, userAccounts] of byUser) {
      const startedAt = new Date();
      let recordsWritten = 0;
      let status: InsightSyncStatus = InsightSyncStatus.SUCCESS;
      let message: string | undefined;

      try {
        const token = await this.facebookService.getValidAccessToken(userId);
        // fb page id -> our FacebookPage.id. Pages are a shared resource, so
        // any active page is a valid mapping target, not just ones this
        // particular user happened to connect.
        const pages = await this.prisma.facebookPage.findMany({
          where: {
            isActive: true,
            ...(options.pageIds?.length ? { id: { in: options.pageIds } } : {}),
          },
          select: { id: true, pageId: true },
        });
        const pageIdByFbId = new Map(
          pages.map((page) => [page.pageId, page.id]),
        );

        for (const account of userAccounts) {
          recordsWritten += await this.syncAdAccount(
            account.adAccountId,
            token,
            userId,
            pageIdByFbId,
            options.since,
            options.until,
          );
        }
      } catch (error) {
        status = InsightSyncStatus.FAILED;
        message = (error as Error).message;
        this.logger.error(`Ads sync failed for user ${userId}: ${message}`);
      }

      await this.prisma.insightSyncLog
        .create({
          data: {
            scope: InsightSyncScope.ADS,
            status,
            since: options.since,
            until: options.until,
            recordsWritten,
            message: message ?? null,
            startedAt,
            durationMs: Date.now() - startedAt.getTime(),
          },
        })
        .catch(() => undefined);

      results.push({
        userId,
        adAccounts: userAccounts.length,
        recordsWritten,
        status,
        message,
      });
    }

    return results;
  }

  private async syncAdAccount(
    adAccountId: string,
    token: string,
    userId: string,
    pageIdByFbId: Map<string, string>,
    since: Date,
    until: Date,
  ): Promise<number> {
    const limit = this.configService.get<number>('insights.postsPerSync', 100);
    const actionTypes = this.actionTypes();

    const [rows, adToFbPage] = await Promise.all([
      this.fbGraph.getAdInsights(
        adAccountId,
        token,
        {
          since: formatDate(since),
          until: formatDate(until),
          limit: limit * 10,
        },
        userId,
      ),
      this.fbGraph.getAdsPageMap(adAccountId, token, limit * 10, userId),
    ]);

    // "<our page id>|<YYYY-MM-DD>" -> running totals
    const buckets = new Map<string, AdsBucket>();

    for (const row of rows) {
      const fbPageId = row.ad_id ? adToFbPage.get(row.ad_id) : undefined;
      const pageId = fbPageId ? pageIdByFbId.get(fbPageId) : undefined;
      if (!pageId) {
        continue;
      }

      const key = `${pageId}|${row.date_start}`;
      const bucket =
        buckets.get(key) ??
        ({
          spend: 0,
          impressions: 0,
          reach: 0,
          clicks: 0,
          linkClicks: 0,
          messagingConversationsStarted: 0,
          currency: row.account_currency ?? '',
          actions: {},
        } satisfies AdsBucket);

      bucket.spend += toNumber(row.spend);
      bucket.impressions += toNumber(row.impressions);
      bucket.reach += toNumber(row.reach);
      bucket.clicks += toNumber(row.clicks);
      bucket.linkClicks += this.sumActions(row, actionTypes.linkClick);
      bucket.messagingConversationsStarted += this.sumActions(
        row,
        actionTypes.messagingConversationStarted,
      );
      for (const action of row.actions ?? []) {
        bucket.actions[action.action_type] =
          (bucket.actions[action.action_type] ?? 0) + toNumber(action.value);
      }
      buckets.set(key, bucket);
    }

    for (const [key, bucket] of buckets) {
      const [pageId, date] = key.split('|');
      // CPC is per link click where the objective produces them, and per
      // click otherwise (message campaigns report no link clicks).
      const cpcDenominator = bucket.linkClicks || bucket.clicks;
      const data = {
        currency: bucket.currency,
        spend: bucket.spend,
        impressions: Math.round(bucket.impressions),
        reach: Math.round(bucket.reach),
        clicks: Math.round(bucket.clicks),
        linkClicks: Math.round(bucket.linkClicks),
        cpc: safeRatio(bucket.spend, cpcDenominator),
        cpm: safeRatio(bucket.spend * 1000, bucket.impressions),
        ctr: safeRatio(bucket.linkClicks || bucket.clicks, bucket.impressions),
        messagingConversationsStarted: Math.round(
          bucket.messagingConversationsStarted,
        ),
        costPerMessage: safeRatio(
          bucket.spend,
          bucket.messagingConversationsStarted,
        ),
        actions: Object.keys(bucket.actions).length
          ? (bucket.actions as Prisma.InputJsonObject)
          : Prisma.DbNull,
      };

      await this.prisma.pageAdsInsight.upsert({
        where: {
          pageId_adAccountId_date: {
            pageId,
            adAccountId,
            date: toUtcDate(date),
          },
        },
        create: { pageId, adAccountId, date: toUtcDate(date), ...data },
        update: data,
      });
    }

    return buckets.size;
  }

  private sumActions(row: FbAdInsightRow, types: string[]): number {
    return (row.actions ?? [])
      .filter((action) => types.includes(action.action_type))
      .reduce((sum, action) => sum + toNumber(action.value), 0);
  }

  /** Defaults patched by FB_INSIGHTS_ADS_ACTION_TYPES, when it parses. */
  private actionTypes(): typeof DEFAULT_ADS_ACTION_TYPES {
    const raw = this.configService.get<string>('insights.adsActionTypes');
    if (!raw?.trim()) {
      return DEFAULT_ADS_ACTION_TYPES;
    }
    try {
      return {
        ...DEFAULT_ADS_ACTION_TYPES,
        ...(JSON.parse(raw) as Partial<typeof DEFAULT_ADS_ACTION_TYPES>),
      };
    } catch (error) {
      this.logger.error(
        `Ignoring FB_INSIGHTS_ADS_ACTION_TYPES: ${(error as Error).message}`,
      );
      return DEFAULT_ADS_ACTION_TYPES;
    }
  }
}
