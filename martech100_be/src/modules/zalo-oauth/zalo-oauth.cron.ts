import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { ZaloOAuthService } from './zalo-oauth.service';

/**
 * Keeps official Zalo OA connections alive. Zalo access tokens expire after
 * ~1h; without this, a connection made once would silently stop working an
 * hour later with no automatic recovery (see ZaloOAuthService.refreshToken,
 * which existed but was never wired up to anything).
 */
@Injectable()
export class ZaloOAuthCron implements OnApplicationBootstrap {
  private readonly logger = new Logger(ZaloOAuthCron.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly zaloOAuth: ZaloOAuthService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.zaloOAuth.isConfigured()) return;

    const expression =
      this.configService.get<string>('zalo.refreshCron') ?? '*/15 * * * *';

    const job = new CronJob(expression, () => void this.run(), null, false);
    this.schedulerRegistry.addCronJob('zalo-oauth-refresh', job);
    job.start();
  }

  private async run(): Promise<void> {
    try {
      await this.zaloOAuth.refreshExpiringConnections();
    } catch (error) {
      this.logger.error(
        `Zalo OAuth refresh cron failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
