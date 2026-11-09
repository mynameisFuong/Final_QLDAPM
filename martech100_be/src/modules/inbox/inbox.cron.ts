import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { InboxSyncService } from './inbox-sync.service';

/**
 * Pulls Messenger conversations + messages for every linked Page on a fixed
 * cadence (every 30 minutes by default).
 *
 * This is a safety net, not the primary update path — two things already
 * keep the inbox current without it:
 *   - The realtime webhook (`InboxWebhookController`): Facebook pushes a
 *     message into our DB the instant it's sent.
 *   - The on-demand refresh a thread gets when an agent opens it, if it has
 *     gone quiet 24h+ (`InboxSyncService.refreshConversation`).
 *
 * What's left for this cron to cover: a webhook delivery that silently
 * drops, a per-Page subscription that lapses, or a thread nobody happens to
 * open. It costs one Graph API call per Page (the `/conversations` edge),
 * not per conversation, so running it every 30 minutes is cheap.
 */
@Injectable()
export class InboxCron implements OnModuleInit {
  private readonly logger = new Logger(InboxCron.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly inboxSyncService: InboxSyncService,
  ) {}

  onModuleInit() {
    if (!this.configService.get<boolean>('inbox.syncEnabled')) {
      this.logger.warn(
        'Inbox sync cron disabled (FB_INBOX_SYNC_ENABLED=false) — the realtime webhook still works',
      );
      return;
    }

    const expression = this.configService.get<string>('inbox.syncCron')!;
    const timeZone = this.configService.get<string>('inbox.cronTimezone');

    const job = new CronJob(
      expression,
      () => {
        // A throwing tick would be an unhandled rejection; InboxSyncService
        // already logs its own per-page failures, so this only guards the
        // scheduler itself.
        this.run().catch((error: Error) =>
          this.logger.error(`inbox-sync failed: ${error.message}`, error.stack),
        );
      },
      null,
      false,
      timeZone,
    );

    this.schedulerRegistry.addCronJob('inbox-sync', job);
    job.start();
    this.logger.log(
      `Registered cron "inbox-sync": ${expression} (${timeZone})`,
    );
  }

  async run(): Promise<void> {
    const result = await this.inboxSyncService.syncPages();
    this.logger.log(
      `Inbox sync finished: ${result.pagesSynced} page(s), ` +
        `${result.conversationsSynced} conversation(s), ${result.messagesSynced} message(s)` +
        (result.failures.length
          ? `, ${result.failures.length} page(s) failed`
          : ''),
    );
  }
}
