import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Subscription, merge, timer } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkSignals } from '../zalo-bulk/zalo-bulk-signals';
import { WebhookEvent } from '../webhook-apps/webhook-event.base';
import {
  ZaloBulkCampaignCancelledWebhookEvent,
  ZaloBulkCampaignCompletedWebhookEvent,
  ZaloBulkCampaignPausedWebhookEvent,
  ZaloBulkCampaignStartedWebhookEvent,
  ZaloBulkEventData,
  ZaloBulkMessageFailedWebhookEvent,
  ZaloBulkMessageSentWebhookEvent,
  ZaloBulkRecipientFinishedWebhookEvent,
} from '../webhook-apps/events/zalo-bulk.webhook-events';

/** How often to re-read the log even without a signal, in case one is missed. */
const SAFETY_SWEEP_MS = 15_000;
const BATCH_SIZE = 100;

@Injectable()
export class ZaloBulkWebhookService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ZaloBulkWebhookService.name);
  private subscription?: Subscription;
  private cursor = 0n;
  private draining = false;
  private resweep = false;
  private stopped = false;

  /**
   * Which recorded campaign event kinds go out as webhooks. The rest of the
   * log — import progress, lookups, backoffs, "sending now" — describes how
   * the worker is getting there, not an outcome worth delivering.
   */
  private readonly delivered: Record<string, WebhookEvent<ZaloBulkEventData>>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly signals: ZaloBulkSignals,
    started: ZaloBulkCampaignStartedWebhookEvent,
    paused: ZaloBulkCampaignPausedWebhookEvent,
    completed: ZaloBulkCampaignCompletedWebhookEvent,
    cancelled: ZaloBulkCampaignCancelledWebhookEvent,
    recipientFinished: ZaloBulkRecipientFinishedWebhookEvent,
    messageSent: ZaloBulkMessageSentWebhookEvent,
    messageFailed: ZaloBulkMessageFailedWebhookEvent,
  ) {
    this.delivered = {
      RUNNING: started,
      PAUSED: paused,
      COMPLETED: completed,
      CANCELLED: cancelled,
      RECIPIENT_RESULT: recipientFinished,
      MESSAGE_SENT: messageSent,
      MESSAGE_RESULT: messageFailed,
    };
  }

  /**
   * Campaign events are written inside the worker's transactions, so they
   * cannot be delivered at the call site — an HTTP post would run inside the
   * transaction and could announce work that then rolls back. Instead this
   * tails the committed `ZaloBulkEvent` log by id, exactly as the progress SSE
   * stream does, waking on the same campaign signal.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const latest = await this.prisma.zaloBulkEvent.findFirst({
        orderBy: { id: 'desc' },
        select: { id: true },
      });
      // Start at the newest row: a restart delivers what happens from now on,
      // never a replay of campaigns that already ran.
      this.cursor = latest?.id ?? 0n;
    } catch (error) {
      this.cursor = 0n;
      this.logger.warn(
        `Zalo bulk webhook cursor init skipped: ${(error as Error).message}`,
      );
    }
    this.subscription = merge(
      this.signals.changes$,
      timer(SAFETY_SWEEP_MS, SAFETY_SWEEP_MS),
    ).subscribe(() => {
      this.drain().catch((error: unknown) => {
        this.logger.warn(
          `Zalo bulk webhook drain failed: ${(error as Error).message}`,
        );
      });
    });
  }

  onModuleDestroy() {
    this.stopped = true;
    this.subscription?.unsubscribe();
  }

  /** Serialised: a signal arriving mid-drain queues one more pass, not a race. */
  private async drain(): Promise<void> {
    if (this.draining) {
      this.resweep = true;
      return;
    }
    this.draining = true;
    try {
      do {
        this.resweep = false;
        while (await this.deliverBatch());
      } while (this.resweep && !this.stopped);
    } finally {
      this.draining = false;
    }
  }

  /** Returns true when there may be more rows waiting. */
  private async deliverBatch(): Promise<boolean> {
    if (this.stopped) return false;
    const rows = await this.prisma.zaloBulkEvent.findMany({
      where: { id: { gt: this.cursor } },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
      include: {
        campaign: {
          select: { id: true, userId: true, name: true, accountId: true },
        },
      },
    });
    if (!rows.length) return false;

    for (const row of rows) {
      const webhook = this.delivered[row.kind];
      // Advance past ignored kinds too, so the cursor never stalls on them.
      this.cursor = row.id;
      if (!webhook) continue;
      const payload = (row.data as Record<string, unknown>) ?? {};
      await webhook.emit(row.campaign.userId, {
        accountId: row.campaign.accountId,
        ...payload,
        userId: row.campaign.userId,
        campaignId: row.campaign.id,
        campaignName: row.campaign.name,
        occurredAt: row.createdAt.toISOString(),
      });
    }
    return rows.length === BATCH_SIZE;
  }
}
