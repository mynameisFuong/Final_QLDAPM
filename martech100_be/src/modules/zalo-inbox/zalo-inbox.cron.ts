import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';

/** Boot/periodic restore enters the connector's single bounded recovery gate.
 * EXPIRED credentials require QR; cron never retries them. */
@Injectable()
export class ZaloInboxCron implements OnApplicationBootstrap {
  private readonly logger = new Logger(ZaloInboxCron.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly zaloPersonal: ZaloPersonalService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.configService.get<boolean>('zaloPersonal.connectorEnabled')) {
      return;
    }

    const expression = this.configService.get<string>(
      'zaloPersonal.restoreCron',
    )!;
    const job = new CronJob(expression, () => void this.run(), null, false);
    this.schedulerRegistry.addCronJob('zalo-personal-restore', job);
    job.start();
    this.logger.log(`Registered cron "zalo-personal-restore": ${expression}`);

    // Don't wait for the first tick — a nick the DB still marks connected
    // receives nothing until its session is actually back.
    void this.run();
  }

  private async run(): Promise<void> {
    try {
      const { restored, failed } =
        await this.zaloPersonal.restoreActiveSessions();
      if (restored || failed) {
        this.logger.log(
          `Zalo Personal sessions: ${restored} live, ${failed} unavailable`,
        );
      }
    } catch {
      const message = 'SESSION_RESTORE_FAILED';
      this.logger.error(`zalo-personal-restore failed: ${message}`);
    }
  }
}
