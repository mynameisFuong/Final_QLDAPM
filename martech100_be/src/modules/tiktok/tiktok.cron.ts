import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { TikTokSyncService } from './tiktok-sync.service';
import { TikTokBusinessCommentsService } from './tiktok-business-comments.service';

@Injectable()
export class TikTokCron implements OnModuleInit {
  private readonly logger = new Logger(TikTokCron.name);
  private running = false;
  constructor(
    private readonly config: ConfigService,
    private readonly scheduler: SchedulerRegistry,
    private readonly sync: TikTokSyncService,
    private readonly businessComments: TikTokBusinessCommentsService,
  ) {}
  onModuleInit() {
    if (!this.config.get<boolean>('tiktok.syncEnabled')) return;
    const job = new CronJob(
      this.config.getOrThrow<string>('tiktok.syncCron'),
      () => {
        void this.run();
      },
      null,
      false,
      this.config.getOrThrow<string>('tiktok.cronTimezone'),
    );
    this.scheduler.addCronJob('tiktok-sync', job);
    job.start();
  }
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.sync.syncAll();
      if (result.failed.length)
        this.logger.warn(
          `${result.failed.length} tài khoản TikTok chưa đồng bộ thành công.`,
        );
      const comments = await this.businessComments.syncAll();
      if (comments.failed.length)
        this.logger.warn(`${comments.failed.length} tài khoản TikTok chưa đồng bộ bình luận thành công.`);
    } catch {
      this.logger.error(
        'Không thể đồng bộ TikTok. Dữ liệu database được giữ nguyên.',
      );
    } finally {
      this.running = false;
    }
  }
}
