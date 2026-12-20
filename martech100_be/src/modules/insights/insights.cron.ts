import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import {
  InsightSyncScope,
  InsightSyncStatus,
  PageLinkStatus,
} from '@prisma/client';
import { CronJob } from 'cron';
import { PrismaService } from '../../prisma/prisma.service';
import { InsightsAdsService } from './insights-ads.service';
import { InsightsSyncService } from './insights-sync.service';
import { addDays, toUtcDate } from './insights.util';

const GRAPH_SCOPES: InsightSyncScope[] = [
  InsightSyncScope.DAILY,
  InsightSyncScope.POSTS,
  InsightSyncScope.VIDEOS,
  InsightSyncScope.CONVERSATIONS,
];

/**
 * Schedules the insight pulls (page daily metrics, posts, videos). Inbox has
 * its own cron — see `InboxCron` — on a much tighter cadence (every 30
 * minutes vs. once a day), since a stale conversation matters a lot sooner
 * than a stale reach number.
 *
 * Two kinds of pass, not three:
 *   - `initial` — a page's ONE-TIME full history pull, covering every scope
 *     (page daily metrics, posts, videos) back `insights.initialLookbackDays`
 *     days. Runs once per page, gated by
 *     `FacebookPage.initialSyncedAt`; once it succeeds that page never gets
 *     an initial pass again.
 *   - `daily` — every page that already had its initial pass gets just
 *     yesterday's (+ a day of slack for restated numbers) data.
 *
 * This replaces an earlier three-cadence schedule (an every-3-hours "fresh"
 * pass plus a nightly 7/30-day rescan on top of it), which kept re-reading
 * the same weeks of history on every tick regardless of whether anything
 * about them could still change. Both passes now run from the same single
 * daily cron tick, so a deployment makes at most one Graph API pass per page
 * per day (two, counting Ads, which stays separate because it needs its own
 * permission and keeps moving for longer).
 */
@Injectable()
export class InsightsCron implements OnModuleInit {
  private readonly logger = new Logger(InsightsCron.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly prisma: PrismaService,
    private readonly syncService: InsightsSyncService,
    private readonly adsService: InsightsAdsService,
  ) {}

  onModuleInit() {
    if (!this.configService.get<boolean>('insights.enabled')) {
      this.logger.warn(
        'Page Insights pipeline disabled (FB_INSIGHTS_ENABLED=false) — no cron registered',
      );
      return;
    }

    this.register('insights-sync', 'insights.syncCron', () => this.runSync());

    if (this.configService.get<boolean>('insights.adsEnabled')) {
      this.register('insights-ads', 'insights.adsCron', () => this.runAds());
    }

    // Also run once at boot: a page connected since the last cron tick
    // shouldn't sit empty until tomorrow night just to get its initial pull.
    this.runSync().catch((error: Error) =>
      this.logger.error(`Startup sync failed: ${error.message}`, error.stack),
    );
  }

  // -----------------------------------------------------------------------

  /** One tick: initial pass for brand-new pages, daily pass for the rest. */
  async runSync(): Promise<void> {
    await this.runInitialSync();
    await this.runDailySync();
  }

  /** Every page that has never completed a full sync — covers its entire history, once. */
  private async runInitialSync(): Promise<void> {
    const pages = await this.prisma.facebookPage.findMany({
      where: {
        isActive: true,
        linkStatus: PageLinkStatus.LINKED,
        pageAccessToken: { not: null },
        initialSyncedAt: null,
      },
      select: { id: true },
    });

    if (pages.length === 0) {
      return;
    }

    const pageIds = pages.map((page) => page.id);
    const lookback = this.configService.get<number>(
      'insights.initialLookbackDays',
      365,
    );
    const until = toUtcDate(new Date());
    const since = addDays(until, -(lookback - 1));

    const results = await this.syncService.syncPages({
      scopes: GRAPH_SCOPES,
      since,
      until,
      pageIds,
    });

    // A page whose POSTS scope failed (or every scope failed) is left ungated,
    // so the next tick retries the full 365-day post history pass instead of
    // silently downgrading it to the much narrower daily window.
    const synced = results
      .filter((result) => {
        const postsScope = result.scopes.find(
          (scope) => scope.scope === InsightSyncScope.POSTS,
        );
        const postsOk =
          !postsScope || postsScope.status !== InsightSyncStatus.FAILED;
        return (
          postsOk &&
          result.scopes.some(
            (scope) => scope.status !== InsightSyncStatus.FAILED,
          )
        );
      })
      .map((result) => result.pageId);

    if (synced.length) {
      await this.prisma.facebookPage.updateMany({
        where: { id: { in: synced } },
        data: { initialSyncedAt: new Date() },
      });
    }

    this.logger.log(
      `Initial sync finished for ${results.length} page(s), ${synced.length} marked complete ` +
        `(last ${lookback} day(s))`,
    );
  }

  /** Every already-synced page — just yesterday's (+ slack) data. */
  private async runDailySync(): Promise<void> {
    const pages = await this.prisma.facebookPage.findMany({
      where: {
        isActive: true,
        linkStatus: PageLinkStatus.LINKED,
        pageAccessToken: { not: null },
        initialSyncedAt: { not: null },
      },
      select: { id: true },
    });

    if (pages.length === 0) {
      return;
    }

    const pageIds = pages.map((page) => page.id);
    const lookback = this.configService.get<number>(
      'insights.dailyLookbackDays',
      2,
    );
    const until = toUtcDate(new Date());
    const since = addDays(until, -(lookback - 1));

    const results = await this.syncService.syncPages({
      scopes: GRAPH_SCOPES,
      since,
      until,
      pageIds,
    });

    this.logger.log(
      `Daily sync finished for ${results.length} page(s) (last ${lookback} day(s))`,
    );
  }

  /** Daily Ads pass — spend, CPC and cost per message. Separate permission, separate schedule. */
  async runAds(): Promise<void> {
    const until = toUtcDate(new Date());
    const lookback = this.configService.get<number>(
      'insights.adsLookbackDays',
      2,
    );

    const results = await this.adsService.syncAds({
      since: addDays(until, -(lookback - 1)),
      until,
    });

    this.logger.log(
      `Ads insights pass finished for ${results.length} user(s) ` +
        `(last ${lookback} day(s))`,
    );
  }

  // -----------------------------------------------------------------------

  private register(
    name: string,
    configKey: string,
    handler: () => Promise<void>,
  ) {
    const expression = this.configService.get<string>(configKey)!;
    const timeZone = this.configService.get<string>('insights.cronTimezone');

    const job = new CronJob(
      expression,
      () => {
        // A throwing tick would be an unhandled rejection; the sync services
        // already log their own failures, so this only guards the scheduler.
        handler().catch((error: Error) =>
          this.logger.error(`${name} failed: ${error.message}`, error.stack),
        );
      },
      null,
      false,
      timeZone,
    );

    this.schedulerRegistry.addCronJob(name, job);
    job.start();
    this.logger.log(`Registered cron "${name}": ${expression} (${timeZone})`);
  }
}
