import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Subscription } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { InboxEventsService } from '../inbox/inbox-events.service';
import { ZaloInboxEventsService } from '../zalo-inbox/zalo-inbox-events.service';
import { CrmAccessService } from './crm-access.service';
import { CrmDataset } from './dto/profile.dto';
import { ProfilesService } from './profiles.service';

/** Single-process, bounded cache reconciliation. Restart deliberately rescans
 * cache: DB identity uniqueness and transactions are the durable checkpoint. */
@Injectable()
export class CrmSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CrmSyncService.name);
  private subscriptions: Subscription[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private stopped = false;
  private userCursor?: string;
  private readonly cursors = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly access: CrmAccessService,
    private readonly facebook: InboxEventsService,
    private readonly zalo: ZaloInboxEventsService,
  ) {}

  onApplicationBootstrap() {
    this.subscriptions = [
      this.facebook.stream.subscribe(() => this.wake()),
      this.zalo.changes.subscribe((event) => {
        if (
          [
            'message:new',
            'message:update',
            'conversation:update',
            'sync:status',
            'connection:update',
          ].includes(event.type)
        )
          this.wake();
      }),
    ];
    this.wake();
  }

  private wake() {
    if (this.timer || this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.reconcile();
    }, 5000);
  }

  @Cron('0 * * * * *')
  async reconcile() {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      // Scan users with keyset pagination, never an unbounded event queue.
      const users = await this.prisma.user.findMany({
        where: this.userCursor ? { id: { gt: this.userCursor } } : {},
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 25,
      });
      for (const user of users) {
        if (this.stopped) break;
        for (const dataset of Object.values(CrmDataset)) {
          const key = `${user.id}:${dataset}`;
          // At most 200 source rows per dataset per pass; continue next pass.
          for (let page = 0; page < 2 && !this.stopped; page++) {
            const result = await this.batch(
              user.id,
              dataset,
              this.cursors.get(key),
            );
            if (!result) break; // Keep failed cursor for later reconciliation.
            if (result.nextCursor) this.cursors.set(key, result.nextCursor);
            else {
              this.cursors.delete(key);
              break;
            }
          }
        }
      }
      this.userCursor = users.length === 25 ? users.at(-1)!.id : undefined;
      this.logger.log('CRM_RECONCILIATION_PASS_COMPLETED');
    } catch {
      // Never log Prisma/provider errors containing credentials or query data.
      this.logger.warn('CRM_RECONCILIATION_FAILED');
    } finally {
      this.running = false;
    }
  }

  private async batch(userId: string, dataset: CrmDataset, after?: string) {
    for (let attempt = 1; attempt <= 3 && !this.stopped; attempt++) {
      try {
        return await this.profiles.automaticSync(userId, {
          dataset,
          after,
          limit: 100,
        });
      } catch {
        if (attempt < 3)
          await new Promise((resolve) =>
            setTimeout(resolve, 250 * 2 ** (attempt - 1)),
          );
      }
    }
    if (!this.stopped) {
      this.logger.warn('CRM_CACHE_BATCH_FAILED');
      try {
        const scope = await this.access.scope(userId);
        // Bound repeated failure records during a prolonged outage.
        const recent = await this.prisma.crmActivity.findFirst({
          where: {
            scopeKey: scope.scopeKey,
            actorId: userId,
            action: 'SYNC_FAILED',
            createdAt: { gte: new Date(Date.now() - 600000) },
          },
          select: { id: true },
        });
        if (!recent)
          await this.prisma.crmActivity.create({
            data: {
              scopeKey: scope.scopeKey,
              actorId: userId,
              action: 'SYNC_FAILED',
              data: { dataset, attempts: 3, code: 'CACHE_PROJECTION_FAILED' },
            },
          });
      } catch {
        this.logger.warn('CRM_SYNC_FAILURE_RECORD_UNAVAILABLE');
      }
    }
    return null;
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}
