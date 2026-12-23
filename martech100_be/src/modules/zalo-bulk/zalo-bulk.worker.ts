import { bulkAdmin, laneSender } from './zalo-senders';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { Prisma, ZaloBulkLane } from '@prisma/client';
import { randomUUID } from 'crypto';
import { Subscription } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkAdapter, classifyBulkError } from './zalo-bulk.adapter';
import {
  invalidateLookupCache,
  readLookupCache,
  writeLookupCache,
} from './zalo-bulk-lookup-cache';
import { refreshCampaign, settleLane } from './zalo-bulk-lanes';
import { ZaloBulkScheduler } from './zalo-bulk-schedule';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { ZaloBulkService, bulkUniqueViolation } from './zalo-bulk.service';
import {
  BULK_BACKOFF_MAX_LEVEL,
  BULK_DEFAULT_BATCH_COOLDOWN_MS,
  BULK_DEFAULT_BATCH_SIZE,
  BULK_DEFAULT_MAX_LOOKUPS_PER_DAY,
  BULK_DEFAULT_MAX_LOOKUPS_PER_HOUR,
  BULK_EXPLICIT_OUTCOMES,
  BULK_FAILURE_STREAK_LIMIT,
  BULK_JITTER_RATIO,
  BULK_LEASE_MS,
  BULK_LOOKAHEAD,
  BULK_LOOKUP_GAP_MS,
  BULK_LOOKUP_MAX_ATTEMPTS,
  BULK_LOOKUP_RETRY_MS,
  BULK_MAX_CONCURRENT_LANES,
  BULK_MAX_SENDS_PER_MINUTE,
  BULK_PERMANENT_CUSTOMER_FAILURES,
  BULK_SEND_WINDOW_MS,
  BULK_TICK_MS,
  BULK_UNEXPLAINED_OUTCOMES,
  BulkProviderError,
  LookupVerdict,
  bulkBackoffDelay,
  bulkJitter,
  bulkSameThreadGap,
} from './zalo-bulk.types';

type Tx = Prisma.TransactionClient;
type TransactOptions = {
  requireRunning?: boolean;
  healthy?: boolean;
  deliverable?: boolean;
};

class LostBulkLease extends Error {}

const CANDIDATE_BATCH = 32;
const RECONCILE_MS = 5_000;
const WAKE_SLACK_MS = 2;
const SELF_IDENTITY_TTL_MS = 60_000;
const SELF_SEND_DETAIL =
  'Zalo ID của số điện thoại trùng với tài khoản đang gửi.';
const REJECTED_OUTCOMES: readonly string[] = [
  'CANNOT_MESSAGE',
  'UNVERIFIED',
  'SELF_SEND',
];

const RECIPIENT_INCLUDE = {
  _count: { select: { messages: true } },
  messages: {
    where: { status: 'PENDING' },
    orderBy: { position: 'asc' },
    take: 1,
  },
} satisfies Prisma.ZaloBulkRecipientInclude;

type Recipient = Prisma.ZaloBulkRecipientGetPayload<{
  include: typeof RECIPIENT_INCLUDE;
}>;
type Message = Recipient['messages'][number];

interface Run {
  kind: 'LOOKUP' | 'SEND' | null;
  startedAt: Date | null;
  gapMs: number;
  cooldown?: boolean;
}

interface WorkerPolicy {
  lookupGapMs: number;
  maxLookupsPerHour: number;
  maxLookupsPerDay: number;
  batchSize: number;
  batchCooldownMs: number;
  jitterRatio: number;
}

function readPolicyNumber(
  config: ConfigService | undefined,
  key: string,
  fallback: number,
  integer = true,
): number {
  const raw = config?.get<string | number>(key);
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return integer ? Math.floor(parsed) : parsed;
}

interface Lease {
  lane: ZaloBulkLane;
  now: Date;
  recovering: boolean;
}

const later = (known: Date, floor: Date) => (known > floor ? known : floor);

const due = (now: Date): Prisma.ZaloBulkLaneWhereInput => ({
  OR: [
    {
      status: 'RUNNING',
      OR: [{ nextActionAt: { lte: now } }, { nextLookupAt: { lte: now } }],
    },
    { status: 'CANCELLING' },
  ],
});

const claimable = (
  now: Date,
  expired: boolean,
): Prisma.ZaloBulkLaneWhereInput =>
  expired
    ? {
        AND: [
          { OR: [due(now), { status: 'PAUSED' }] },
          { leaseToken: { not: null }, leaseUntil: { lte: now } },
        ],
      }
    : { AND: [due(now), { leaseToken: null }] };

@Injectable()
export class ZaloBulkWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ZaloBulkWorker.name);
  private readonly tasks = new Map<string, Promise<void>>();
  private readonly wakeups = new Map<string, NodeJS.Timeout>();
  private readonly dirty = new Set<string>();
  private readonly selfIdentities = new Map<
    string,
    { userId: string | null; at: number }
  >();
  private readonly lookupTimestamps = new Map<string, number[]>();
  private readonly lookupSeeded = new Set<string>();
  private readonly laneBatchSent = new Map<string, number>();
  private readonly policy: WorkerPolicy;
  private subscription?: Subscription;
  private scheduled = false;
  private scanning?: Promise<void>;
  private rescan = false;
  private stopping = false;
  private lastErrorLog = 0;
  private lastReconcile = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapter: ZaloBulkAdapter,
    private readonly service: ZaloBulkService,
    private readonly signals: ZaloBulkSignals,
    private readonly scheduler: ZaloBulkScheduler = new ZaloBulkScheduler(
      prisma,
      signals,
    ),
    @Optional() config?: ConfigService,
  ) {
    this.policy = {
      lookupGapMs: readPolicyNumber(
        config,
        'ZALO_BULK_LOOKUP_GAP_MS',
        BULK_LOOKUP_GAP_MS,
      ),
      maxLookupsPerHour: readPolicyNumber(
        config,
        'ZALO_BULK_MAX_LOOKUPS_PER_HOUR',
        BULK_DEFAULT_MAX_LOOKUPS_PER_HOUR,
      ),
      maxLookupsPerDay: readPolicyNumber(
        config,
        'ZALO_BULK_MAX_LOOKUPS_PER_DAY',
        BULK_DEFAULT_MAX_LOOKUPS_PER_DAY,
      ),
      batchSize: readPolicyNumber(
        config,
        'ZALO_BULK_BATCH_SIZE',
        BULK_DEFAULT_BATCH_SIZE,
      ),
      batchCooldownMs: readPolicyNumber(
        config,
        'ZALO_BULK_BATCH_COOLDOWN_MS',
        BULK_DEFAULT_BATCH_COOLDOWN_MS,
      ),
      jitterRatio: readPolicyNumber(
        config,
        'ZALO_BULK_JITTER_RATIO',
        BULK_JITTER_RATIO,
        false,
      ),
    };
  }

  onModuleInit() {
    this.scheduled = true;
    this.subscription = this.signals.wake$.subscribe(() => void this.tick());
  }

  @Interval(BULK_TICK_MS)
  async tick(): Promise<void> {
    if (this.stopping || !this.service.workerRequested) return;
    if (!this.service.workerEnabled && !(await this.service.ensureSchema()))
      return;
    if (this.scanning) {
      this.rescan = true;
      return;
    }
    this.scanning = this.scanLoop().finally(() => {
      this.scanning = undefined;
    });
    await this.scanning;
  }

  private async scanLoop() {
    try {
      do {
        this.rescan = false;
        await this.scan();
      } while (this.rescan && !this.stopping);
    } catch {
      this.logFailure();
    }
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.subscription?.unsubscribe();
    this.wakeups.forEach((timer) => clearTimeout(timer));
    this.wakeups.clear();
    await this.scanning;
    await Promise.allSettled(this.tasks.values());
  }

  private async scan() {
    await this.reconcile();
    await this.scheduler.activateDue().catch(() => this.logFailure());
    if (this.tasks.size >= BULK_MAX_CONCURRENT_LANES) return;
    const now = await this.now(this.prisma);
    const candidates = await this.prisma.zaloBulkLane.findMany({
      where: { OR: [claimable(now, false), claimable(now, true)] },
      orderBy: [{ nextActionAt: 'asc' }, { createdAt: 'asc' }],
      take: CANDIDATE_BATCH,
      select: { id: true },
    });
    for (const { id } of candidates) {
      if (this.stopping || this.tasks.size >= BULK_MAX_CONCURRENT_LANES) break;
      if (this.tasks.has(id)) continue;
      const task = this.process(id)
        .catch(() => this.logFailure())
        .finally(() => {
          this.tasks.delete(id);
        });
      this.tasks.set(id, task);
    }
  }

  private arm(id: string, delayMs: number) {
    if (this.stopping || !this.scheduled) return;
    clearTimeout(this.wakeups.get(id));
    const timer = setTimeout(
      () => {
        this.wakeups.delete(id);
        void this.tick();
      },
      Math.max(0, delayMs) + WAKE_SLACK_MS,
    );
    timer.unref();
    this.wakeups.set(id, timer);
  }

  private logFailure() {
    if (Date.now() - this.lastErrorLog < 60_000) return;
    this.lastErrorLog = Date.now();
    this.logger.error(
      'Bulk worker operation failed; durable checkpoints will be recovered. Check database availability and migration state.',
    );
  }

  private async now(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<
      { now: Date }[]
    >`SELECT UTC_TIMESTAMP(3) AS now`;
    return rows[0].now;
  }

  private async fence(
    tx: Tx,
    lane: ZaloBulkLane,
    options: TransactOptions = {},
  ) {
    const now = await this.now(tx);
    const changed = await tx.zaloBulkLane.updateMany({
      where: {
        id: lane.id,
        leaseToken: lane.leaseToken,
        leaseUntil: { gt: now },
        ...(options.requireRunning ? { status: 'RUNNING' } : {}),
      },
      data: {
        revision: { increment: 1 },
        ...(options.healthy || options.deliverable
          ? { backoffLevel: 0, lastErrorCode: null }
          : {}),
        ...(options.deliverable ? { failureStreak: 0 } : {}),
      },
    });
    if (!changed.count) throw new LostBulkLease();
    return now;
  }

  private async transact<T>(
    lane: ZaloBulkLane,
    work: (tx: Tx, now: Date) => Promise<T>,
    options?: TransactOptions,
  ): Promise<T> {
    const result = await this.prisma.$transaction(async (tx) =>
      work(tx, await this.fence(tx, lane, options)),
    );
    this.signals.publish(lane.campaignId);
    return result;
  }

  private async event(
    tx: Tx,
    lane: ZaloBulkLane,
    kind: string,
    data: Prisma.InputJsonObject,
  ) {
    await tx.zaloBulkEvent.create({
      data: {
        campaignId: lane.campaignId,
        kind,
        data: { laneId: lane.id, accountId: lane.accountId, ...data },
      },
    });
  }

  private async pause(tx: Tx, lane: ZaloBulkLane, reason: string) {
    const changed = await tx.zaloBulkLane.updateMany({
      where: { id: lane.id, status: 'RUNNING' },
      data: { status: 'PAUSED', pauseReason: reason },
    });
    if (!changed.count) return;
    this.dirty.add(lane.campaignId);
    await this.event(tx, lane, 'LANE_PAUSED', { reason });
  }

  private async backoff(
    tx: Tx,
    lane: ZaloBulkLane,
    failure: BulkProviderError,
  ): Promise<boolean> {
    const current = await tx.zaloBulkLane.findUniqueOrThrow({
      where: { id: lane.id },
      select: { backoffLevel: true, status: true },
    });
    if (current.status !== 'RUNNING') return false;
    const level = current.backoffLevel + 1;
    if (level > BULK_BACKOFF_MAX_LEVEL) {
      await tx.zaloBulkLane.update({
        where: { id: lane.id },
        data: { backoffLevel: 0, lastErrorCode: failure.code },
      });
      await this.pause(tx, lane, failure.code);
      return true;
    }
    const retryAt = new Date(
      (await this.now(tx)).getTime() + bulkBackoffDelay(level),
    );
    await tx.zaloBulkLane.update({
      where: { id: lane.id },
      data: {
        backoffLevel: level,
        lastErrorCode: failure.code,
        nextActionAt: retryAt,
        nextLookupAt: retryAt,
      },
    });
    await this.event(tx, lane, 'BACKOFF', {
      code: failure.code,
      level,
      retryAt: retryAt.toISOString(),
    });
    return false;
  }

  private async selfUserId(accountId: string) {
    const known = this.selfIdentities.get(accountId);
    if (known && Date.now() - known.at < SELF_IDENTITY_TTL_MS)
      return known.userId;
    const account = await this.prisma.zaloPersonalConnection.findUnique({
      where: { id: accountId },
      select: { externalUserId: true },
    });
    const userId = account?.externalUserId ?? null;
    this.selfIdentities.set(accountId, { userId, at: Date.now() });
    return userId;
  }

  private async noteFailure(tx: Tx, lane: ZaloBulkLane) {
    const { failureStreak } = await tx.zaloBulkLane.update({
      where: { id: lane.id },
      data: { failureStreak: { increment: 1 } },
      select: { failureStreak: true },
    });
    if (failureStreak < BULK_FAILURE_STREAK_LIMIT) return;
    await tx.zaloBulkLane.update({
      where: { id: lane.id },
      data: { failureStreak: 0, lastErrorCode: 'REPEATED_PROVIDER_ERRORS' },
    });
    await this.pause(tx, lane, 'REPEATED_PROVIDER_ERRORS');
  }

  private async finishRecipient(
    tx: Tx,
    lane: ZaloBulkLane,
    recipient: Pick<Recipient, 'id' | 'rowNumber'>,
    status: string,
    errorCode: string | null = null,
    providerCode: string | null = null,
    errorDetail: string | null = null,
    lookupAttempts?: number,
  ) {
    await tx.zaloBulkRecipient.update({
      where: { id: recipient.id },
      data: {
        status,
        errorCode,
        providerCode,
        errorDetail,
        ...(lookupAttempts === undefined ? {} : { lookupAttempts }),
        completedAt: await this.now(tx),
      },
    });
    if (status !== 'SUCCESS')
      await tx.zaloBulkMessage.updateMany({
        where: { recipientId: recipient.id, status: 'PENDING' },
        data: { status: 'SKIPPED', errorCode: 'PREVIOUS_STEP_NOT_CONFIRMED' },
      });
    await this.event(tx, lane, 'RECIPIENT_RESULT', {
      recipientId: recipient.id,
      rowNumber: recipient.rowNumber,
      status,
      errorCode,
      providerCode,
      errorDetail,
    });
  }

  private async process(id: string) {
    const lease = await this.acquire(id, randomUUID());
    if (!lease) return;
    const { lane } = lease;
    const run: Run = {
      kind: null,
      startedAt: null,
      gapMs: lane.intervalMs,
    };
    try {
      await this.execute(lease, run);
    } catch (error) {
      if (!(error instanceof LostBulkLease)) {
        await this.recover(lane);
        await this.transact(lane, (tx) =>
          this.pause(tx, lane, 'INTERNAL_WORKER_ERROR'),
        );
        this.logFailure();
      }
    } finally {
      const wakeIn = await this.release(lane, run);
      await this.flush().catch(() => this.logFailure());
      this.signals.publish(lane.campaignId);
      if (wakeIn !== null) this.arm(id, wakeIn);
    }
  }

  private async flush() {
    for (const campaignId of [...this.dirty]) {
      this.dirty.delete(campaignId);
      await this.prisma.$transaction((tx) => refreshCampaign(tx, campaignId));
      this.signals.publish(campaignId);
    }
  }

  private async reconcile() {
    if (Date.now() - this.lastReconcile < RECONCILE_MS) return;
    this.lastReconcile = Date.now();
    const stale = await this.prisma.zaloBulkCampaign.findMany({
      where: {
        status: { in: ['RUNNING', 'CANCELLING'] },
        lanes: { none: { status: { in: ['RUNNING', 'CANCELLING'] } } },
      },
      select: { id: true },
      take: 20,
    });
    for (const { id } of stale) this.dirty.add(id);
    await this.flush();
  }

  private async acquire(id: string, token: string): Promise<Lease | null> {
    const now = await this.now(this.prisma);
    const leaseUntil = new Date(now.getTime() + BULK_LEASE_MS);
    const claim = (expired: boolean) =>
      this.prisma.zaloBulkLane.updateMany({
        where: { id, ...claimable(now, expired) },
        data: { leaseToken: token, leaseUntil },
      });
    let recovering = false;
    let won = await claim(false);
    if (!won.count) {
      won = await claim(true);
      recovering = won.count > 0;
    }
    if (!won.count) return null;
    return {
      lane: await this.prisma.zaloBulkLane.findUniqueOrThrow({
        where: { id },
      }),
      now,
      recovering,
    };
  }

  private async execute({ lane, now, recovering }: Lease, run: Run) {
    if (recovering && (await this.recover(lane))) return;
    if (lane.status !== 'RUNNING') return;
    const [owner, window] = await Promise.all([
      bulkAdmin(this.prisma, lane.userId),
      this.prisma.zaloBulkRecipient.findMany({
        where: {
          laneId: lane.id,
          status: { in: ['PENDING', 'PROCESSING'] },
        },
        orderBy: { rowNumber: 'asc' },
        take: BULK_LOOKAHEAD,
        include: RECIPIENT_INCLUDE,
      }),
    ]);
    if (!owner) {
      await this.transact(lane, (tx) =>
        this.pause(tx, lane, 'OWNER_NO_LONGER_ADMIN'),
      );
      return;
    }
    const sender = await laneSender(this.prisma, lane);
    if (!sender) {
      await this.transact(lane, (tx) =>
        this.pause(tx, lane, 'SENDER_ACCESS_REVOKED'),
      );
      return;
    }
    const head = window[0];
    if (!head) return;
    if (!head._count.messages) {
      await this.transact(
        lane,
        (tx) =>
          this.finishRecipient(tx, lane, head, 'SKIPPED', 'NO_MESSAGE_CONTENT'),
        { requireRunning: true },
      );
      return;
    }
    if (head.targetUserId && lane.nextActionAt <= now)
      return this.send(lane, head, now, run, sender);
    const unresolved = head.targetUserId
      ? window
          .slice(1)
          .find((item) => !item.targetUserId && item._count.messages)
      : head;
    if (unresolved && lane.nextLookupAt <= now)
      return this.lookup(lane, unresolved, now, run, sender);
    await this.park(lane, head, unresolved);
  }

  private async park(
    lane: ZaloBulkLane,
    head: Recipient,
    unresolved: Recipient | undefined,
  ) {
    const data = !head.targetUserId
      ? { nextActionAt: lane.nextLookupAt }
      : !unresolved
        ? { nextLookupAt: lane.nextActionAt }
        : null;
    if (data) await this.reschedule(lane, data);
  }

  private reschedule(
    lane: ZaloBulkLane,
    data: { nextActionAt?: Date; nextLookupAt?: Date },
  ) {
    return this.prisma.zaloBulkLane.updateMany({
      where: { id: lane.id, leaseToken: lane.leaseToken },
      data,
    });
  }

  private async sendWindowWait(lane: ZaloBulkLane, now: Date) {
    const recent = await this.prisma.zaloBulkMessage.findMany({
      where: {
        attemptedAt: {
          gt: new Date(now.getTime() - BULK_SEND_WINDOW_MS),
        },
        recipient: { lane: { accountId: lane.accountId } },
      },
      orderBy: { attemptedAt: 'desc' },
      take: BULK_MAX_SENDS_PER_MINUTE,
      select: { attemptedAt: true },
    });
    if (recent.length < BULK_MAX_SENDS_PER_MINUTE) return 0;
    const oldest = recent[recent.length - 1].attemptedAt!;
    return Math.max(
      0,
      oldest.getTime() + BULK_SEND_WINDOW_MS - now.getTime() + 50,
    );
  }

  private async connection(lane: ZaloBulkLane, sender: string) {
    try {
      return await this.adapter.ready(sender, lane.accountId);
    } catch (error) {
      const failure = classifyBulkError(error);
      await this.transact(lane, async (tx) => {
        if (failure.backoff) await this.backoff(tx, lane, failure);
        else await this.pause(tx, lane, failure.code);
      });
      return null;
    }
  }

  private async lookupQuotaWait(
    accountId: string,
    now: Date,
  ): Promise<{ code: string; retryAt: Date } | null> {
    if (!this.policy.maxLookupsPerHour && !this.policy.maxLookupsPerDay)
      return null;
    const nowMs = now.getTime();
    const dayAgoMs = nowMs - 86_400_000;
    if (!this.lookupSeeded.has(accountId)) {
      this.lookupSeeded.add(accountId);
      const cacheModel = (
        this.prisma as unknown as {
          zaloBulkLookupCache?: {
            findMany?: (args: {
              where: { accountId: string; resolvedAt: { gt: Date } };
              orderBy: { resolvedAt: 'asc' };
              select: { resolvedAt: true };
            }) => Promise<{ resolvedAt: Date }[]>;
          };
        }
      ).zaloBulkLookupCache;
      if (typeof cacheModel?.findMany === 'function') {
        const recent = await cacheModel.findMany({
          where: { accountId, resolvedAt: { gt: new Date(dayAgoMs) } },
          orderBy: { resolvedAt: 'asc' },
          select: { resolvedAt: true },
        });
        const existing = this.lookupTimestamps.get(accountId) ?? [];
        const merged = [
          ...recent.map((row) => row.resolvedAt.getTime()),
          ...existing,
        ].sort((a, b) => a - b);
        this.lookupTimestamps.set(accountId, merged);
      }
    }
    const dayTimestamps = (this.lookupTimestamps.get(accountId) ?? []).filter(
      (at) => at > dayAgoMs,
    );
    this.lookupTimestamps.set(accountId, dayTimestamps);
    if (
      this.policy.maxLookupsPerDay > 0 &&
      dayTimestamps.length >= this.policy.maxLookupsPerDay
    ) {
      return {
        code: 'SOFT_LOOKUP_DAILY_LIMIT',
        retryAt: new Date(dayTimestamps[0] + 86_400_000 + 5_000),
      };
    }
    if (this.policy.maxLookupsPerHour > 0) {
      const hourAgoMs = nowMs - 3_600_000;
      const hourTimestamps = dayTimestamps.filter((at) => at > hourAgoMs);
      if (hourTimestamps.length >= this.policy.maxLookupsPerHour) {
        return {
          code: 'SOFT_LOOKUP_HOURLY_LIMIT',
          retryAt: new Date(hourTimestamps[0] + 3_600_000 + 5_000),
        };
      }
    }
    return null;
  }

  private recordLookupTimestamp(accountId: string, now: Date) {
    const nowMs = now.getTime();
    const list = (this.lookupTimestamps.get(accountId) ?? []).filter(
      (at) => at > nowMs - 86_400_000,
    );
    list.push(nowMs);
    this.lookupTimestamps.set(accountId, list);
  }

  private async lookup(
    lane: ZaloBulkLane,
    recipient: Recipient,
    now: Date,
    run: Run,
    sender: string,
  ) {
    const [cached, selfUserId] = await Promise.all([
      readLookupCache(this.prisma, lane.accountId, recipient.phone, now),
      this.selfUserId(lane.accountId),
    ]);
    if (cached) {
      try {
        await this.transact(
          lane,
          (tx) => this.resolve(tx, lane, recipient, cached, true, selfUserId),
          { requireRunning: true },
        );
      } catch (error) {
        if (!(error instanceof LostBulkLease))
          await this.rejectLookup(lane, recipient, error);
      }
      return;
    }
    const quota = await this.lookupQuotaWait(lane.accountId, now);
    if (quota) {
      await this.transact(
        lane,
        async (tx) => {
          await tx.zaloBulkLane.update({
            where: { id: lane.id },
            data: { lastErrorCode: quota.code, nextLookupAt: quota.retryAt },
          });
          await this.event(tx, lane, 'BACKOFF', {
            code: quota.code,
            level: 1,
            retryAt: quota.retryAt.toISOString(),
          });
        },
        { requireRunning: true },
      );
      return;
    }
    const connectionId = await this.connection(lane, sender);
    if (!connectionId) return;
    run.startedAt = await this.transact(
      lane,
      async (tx, startedAt) => {
        await tx.zaloBulkRecipient.update({
          where: { id: recipient.id },
          data: { status: 'PROCESSING' },
        });
        await this.event(tx, lane, 'LOOKUP_STARTED', {
          recipientId: recipient.id,
          rowNumber: recipient.rowNumber,
          attempt: recipient.lookupAttempts + 1,
        });
        return startedAt;
      },
      { requireRunning: true },
    );
    run.kind = 'LOOKUP';
    this.recordLookupTimestamp(lane.accountId, run.startedAt);
    try {
      const contact = await this.adapter.lookup(connectionId, recipient.phone);
      const verdict: LookupVerdict = contact
        ? {
            kind: 'RESOLVED',
            userId: contact.userId,
            displayName: contact.displayName ?? null,
          }
        : { kind: 'NOT_FOUND' };
      await this.transact(
        lane,
        (tx) => this.resolve(tx, lane, recipient, verdict, false, selfUserId),
        { healthy: true },
      );
    } catch (error) {
      if (error instanceof LostBulkLease) return;
      await this.rejectLookup(lane, recipient, error);
    }
  }

  private async resolve(
    tx: Tx,
    lane: ZaloBulkLane,
    recipient: Recipient,
    verdict: LookupVerdict,
    cached: boolean,
    selfUserId: string | null,
  ) {
    if (await this.cancelling(tx, lane)) return;
    if (verdict.kind === 'NOT_FOUND') {
      await this.finishRecipient(
        tx,
        lane,
        recipient,
        'NOT_FOUND',
        'ZALO_USER_NOT_FOUND',
      );
    } else if (verdict.kind === 'SEARCH_RESTRICTED') {
      await this.finishRecipient(
        tx,
        lane,
        recipient,
        'SEARCH_RESTRICTED',
        verdict.code,
        verdict.providerCode,
        verdict.detail,
      );
    } else if (verdict.kind === 'CANNOT_MESSAGE') {
      await this.finishRecipient(
        tx,
        lane,
        recipient,
        'CANNOT_MESSAGE',
        verdict.code,
        verdict.providerCode,
        verdict.detail,
      );
    } else {
      if (!/^\d{5,30}$/.test(verdict.userId))
        throw new BulkProviderError(
          'INVALID_PROVIDER_USER_ID',
          'UNVERIFIED',
          false,
        );
      if (selfUserId && verdict.userId === selfUserId) {
        await this.finishRecipient(
          tx,
          lane,
          recipient,
          'SELF_SEND',
          'SELF_SEND',
          null,
          SELF_SEND_DETAIL,
        );
        if (!cached)
          await writeLookupCache(tx, lane.accountId, recipient.phone, verdict);
        return;
      }
      await tx.zaloBulkRecipient.update({
        where: { id: recipient.id },
        data: {
          targetUserId: verdict.userId,
          displayName: verdict.displayName?.slice(0, 255) ?? null,
          errorCode: null,
          providerCode: null,
          errorDetail: null,
        },
      });
      await this.event(tx, lane, 'RECIPIENT_RESOLVED', {
        recipientId: recipient.id,
        rowNumber: recipient.rowNumber,
        cached,
      });
    }
    if (!cached)
      await writeLookupCache(tx, lane.accountId, recipient.phone, verdict);
  }

  private async cancelling(tx: Tx, lane: ZaloBulkLane) {
    const current = await tx.zaloBulkLane.findUniqueOrThrow({
      where: { id: lane.id },
      select: { status: true },
    });
    return ['CANCELLING', 'CANCELLED'].includes(current.status);
  }

  private async rejectLookup(
    lane: ZaloBulkLane,
    recipient: Recipient,
    error: unknown,
  ) {
    const failure = bulkUniqueViolation(error)
      ? new BulkProviderError('DUPLICATE_ZALO_USER', 'UNKNOWN_ERROR', false)
      : classifyBulkError(error, true);
    const accountWide = failure.backoff || failure.pause;
    const status =
      BULK_PERMANENT_CUSTOMER_FAILURES[failure.code] ?? failure.outcome;
    await this.transact(
      lane,
      async (tx) => {
        if (await this.cancelling(tx, lane)) return;
        const attempt = recipient.lookupAttempts + 1;
        if (accountWide) {
          await this.recordRecipientFailure(tx, recipient, failure);
          if (failure.retryAfterMs && failure.retryAfterMs > 0) {
            const retryAt = new Date(
              (await this.now(tx)).getTime() + failure.retryAfterMs,
            );
            await tx.zaloBulkLane.update({
              where: { id: lane.id },
              data: {
                lastErrorCode: failure.code,
                nextLookupAt: retryAt,
              },
            });
            await this.event(tx, lane, 'BACKOFF', {
              code: failure.code,
              level: 1,
              retryAt: retryAt.toISOString(),
            });
            return;
          }
          if (failure.backoff) await this.backoff(tx, lane, failure);
          else await this.pause(tx, lane, failure.code);
          return;
        }
        if (failure.safeToRetry && attempt < BULK_LOOKUP_MAX_ATTEMPTS)
          return this.retryLookup(tx, lane, recipient, failure, attempt);
        await this.finishRecipient(
          tx,
          lane,
          recipient,
          status,
          failure.code,
          failure.providerCode,
          failure.detail,
          attempt,
        );
        if (failure.outcome === 'SEARCH_RESTRICTED')
          await writeLookupCache(tx, lane.accountId, recipient.phone, {
            kind: 'SEARCH_RESTRICTED',
            code: failure.code,
            providerCode: failure.providerCode,
            detail: failure.detail,
          });
        else if (failure.code === 'RECIPIENT_ACCOUNT_BLOCKED')
          await writeLookupCache(tx, lane.accountId, recipient.phone, {
            kind: 'CANNOT_MESSAGE',
            code: failure.code,
            providerCode: failure.providerCode,
            detail: failure.detail,
          });
        if (BULK_UNEXPLAINED_OUTCOMES.includes(status))
          await this.noteFailure(tx, lane);
      },
      { healthy: !accountWide && BULK_EXPLICIT_OUTCOMES.includes(status) },
    );
  }

  private recordRecipientFailure(
    tx: Tx,
    recipient: Recipient,
    failure: BulkProviderError,
    lookupAttempts?: number,
  ) {
    return tx.zaloBulkRecipient.update({
      where: { id: recipient.id },
      data: {
        errorCode: failure.code,
        providerCode: failure.providerCode,
        errorDetail: failure.detail,
        ...(lookupAttempts === undefined ? {} : { lookupAttempts }),
      },
    });
  }

  private async retryLookup(
    tx: Tx,
    lane: ZaloBulkLane,
    recipient: Recipient,
    failure: BulkProviderError,
    attempt: number,
  ) {
    await this.recordRecipientFailure(tx, recipient, failure, attempt);
    const retryAt = new Date(
      (await this.now(tx)).getTime() + BULK_LOOKUP_RETRY_MS[attempt - 1],
    );
    await tx.zaloBulkLane.update({
      where: { id: lane.id },
      data: { nextLookupAt: retryAt },
    });
    await this.event(tx, lane, 'LOOKUP_RETRY', {
      recipientId: recipient.id,
      rowNumber: recipient.rowNumber,
      attempt,
      maxAttempts: BULK_LOOKUP_MAX_ATTEMPTS,
      errorCode: failure.code,
      providerCode: failure.providerCode,
      errorDetail: failure.detail,
      retryAt: retryAt.toISOString(),
    });
  }

  private async send(
    lane: ZaloBulkLane,
    recipient: Recipient,
    now: Date,
    run: Run,
    sender: string,
  ) {
    const [connectionId, wait, selfUserId] = await Promise.all([
      this.connection(lane, sender),
      this.sendWindowWait(lane, now),
      this.selfUserId(lane.accountId),
    ]);
    if (!connectionId) return;
    if (selfUserId && recipient.targetUserId === selfUserId) {
      await this.transact(
        lane,
        (tx) =>
          this.finishRecipient(
            tx,
            lane,
            recipient,
            'SELF_SEND',
            'SELF_SEND',
            null,
            SELF_SEND_DETAIL,
          ),
        { requireRunning: true },
      );
      return;
    }
    if (wait > 0) {
      await this.reschedule(lane, {
        nextActionAt: new Date(now.getTime() + wait),
      });
      return;
    }
    const message = recipient.messages[0];
    if (!message)
      throw new Error('Incomplete recipient without pending message');
    await this.transact(
      lane,
      async (tx, attemptedAt) => {
        const changed = await tx.zaloBulkMessage.updateMany({
          where: { id: message.id, status: 'PENDING' },
          data: {
            status: 'SENDING',
            attemptedAt,
            errorCode: null,
            providerCode: null,
            errorDetail: null,
          },
        });
        if (!changed.count) throw new LostBulkLease();
        await this.event(tx, lane, 'MESSAGE_SENDING', {
          messageId: message.id,
          recipientId: recipient.id,
          rowNumber: recipient.rowNumber,
          position: message.position,
          sourceColumn: message.sourceColumn,
          kind: message.kind,
        });
      },
      { requireRunning: true },
    );
    await this.adapter.prepare(
      lane.accountId,
      recipient.targetUserId!,
      recipient.displayName,
    );
    run.startedAt = await this.now(this.prisma);
    run.kind = 'SEND';
    let result: { messageId: string; warning: string | null };
    try {
      result =
        message.kind === 'IMAGE'
          ? await this.sendImage(lane, recipient, message, sender)
          : await this.adapter.send(
              sender,
              lane.accountId,
              recipient.targetUserId!,
              message.content,
            );
    } catch (error) {
      if (error instanceof LostBulkLease) return;
      const failure = classifyBulkError(error);
      if (failure.code === 'IMAGE_ASSET_MISSING') {
        run.kind = null;
        return this.skipImage(lane, recipient, message, failure);
      }
      return this.rejectSend(lane, recipient, message, failure);
    }
    await this.confirmSend(lane, recipient, message, result);
    if (recipient._count.messages - message.position - 1 > 0) {
      run.gapMs = bulkSameThreadGap(lane.intervalMs);
    } else if (this.policy.batchSize > 0 && this.policy.batchCooldownMs > 0) {
      const sent = (this.laneBatchSent.get(lane.id) ?? 0) + 1;
      if (sent >= this.policy.batchSize) {
        this.laneBatchSent.set(lane.id, 0);
        run.gapMs = Math.max(run.gapMs, this.policy.batchCooldownMs);
        run.cooldown = true;
      } else {
        this.laneBatchSent.set(lane.id, sent);
      }
    }
  }

  private sendImage(
    lane: ZaloBulkLane,
    recipient: Recipient,
    message: Message,
    sender: string,
  ) {
    if (!message.assetId)
      throw new BulkProviderError('IMAGE_ASSET_MISSING', 'UNVERIFIED', false);
    return this.adapter.sendImage(
      sender,
      lane.accountId,
      recipient.targetUserId!,
      message.assetId,
    );
  }

  private skipImage(
    lane: ZaloBulkLane,
    recipient: Recipient,
    message: Message,
    failure: BulkProviderError,
  ) {
    return this.transact(lane, async (tx) => {
      const changed = await tx.zaloBulkMessage.updateMany({
        where: { id: message.id, status: 'SENDING' },
        data: { status: 'SKIPPED', errorCode: failure.code },
      });
      if (!changed.count) throw new LostBulkLease();
      await this.event(tx, lane, 'MESSAGE_RESULT', {
        messageId: message.id,
        recipientId: recipient.id,
        rowNumber: recipient.rowNumber,
        position: message.position,
        sourceColumn: message.sourceColumn,
        kind: message.kind,
        status: 'SKIPPED',
        errorCode: failure.code,
        safeToRetry: false,
      });
      if (recipient._count.messages - message.position - 1 > 0) return;
      const sent = await tx.zaloBulkMessage.count({
        where: { recipientId: recipient.id, status: 'SENT' },
      });
      if (sent) await this.finishRecipient(tx, lane, recipient, 'SUCCESS');
      else
        await this.finishRecipient(
          tx,
          lane,
          recipient,
          'SKIPPED',
          failure.code,
        );
    });
  }

  private async rejectSend(
    lane: ZaloBulkLane,
    recipient: Recipient,
    message: Message,
    failure: BulkProviderError,
  ) {
    if (failure.code === 'PROVIDER_UNKNOWN_ERROR') {
      this.logger.warn(
        `Bulk send failed (${lane.campaignId}/${message.id}): providerCode=${failure.providerCode ?? 'none'} detail=${failure.detail ?? 'none'}`,
      );
    }
    const terminal =
      BULK_PERMANENT_CUSTOMER_FAILURES[failure.code] ?? failure.outcome;
    const accountWide = failure.backoff || failure.pause;
    await this.transact(
      lane,
      async (tx) => {
        const status = failure.safeToRetry
          ? 'PENDING'
          : REJECTED_OUTCOMES.includes(failure.outcome)
            ? 'REJECTED'
            : 'UNKNOWN';
        const changed = await tx.zaloBulkMessage.updateMany({
          where: { id: message.id, status: 'SENDING' },
          data: {
            status,
            errorCode: failure.code,
            providerCode: failure.providerCode,
            errorDetail: failure.detail,
          },
        });
        if (!changed.count) throw new LostBulkLease();
        if (failure.providerCode === '114') {
          await invalidateLookupCache(tx, lane.accountId, recipient.phone);
        }
        await this.event(tx, lane, 'MESSAGE_RESULT', {
          messageId: message.id,
          recipientId: recipient.id,
          rowNumber: recipient.rowNumber,
          position: message.position,
          sourceColumn: message.sourceColumn,
          kind: message.kind,
          status,
          errorCode: failure.code,
          providerCode: failure.providerCode,
          errorDetail: failure.detail,
          safeToRetry: failure.safeToRetry,
        });
        if (!failure.safeToRetry) {
          await this.finishRecipient(
            tx,
            lane,
            recipient,
            terminal,
            failure.code,
            failure.providerCode,
            failure.detail,
          );
          if (BULK_UNEXPLAINED_OUTCOMES.includes(terminal))
            await this.noteFailure(tx, lane);
        }
        if (failure.backoff) await this.backoff(tx, lane, failure);
        else if (failure.pause) await this.pause(tx, lane, failure.code);
      },
      {
        deliverable: !accountWide && BULK_EXPLICIT_OUTCOMES.includes(terminal),
      },
    );
  }

  private async confirmSend(
    lane: ZaloBulkLane,
    recipient: Recipient,
    message: Message,
    result: { messageId: string; warning: string | null },
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        await this.transact(
          lane,
          async (tx, confirmedAt) => {
            const confirmed = await tx.zaloBulkMessage.updateMany({
              where: { id: message.id, status: 'SENDING' },
              data: {
                status: 'SENT',
                providerMessageId: result.messageId,
                confirmedAt,
                errorCode: result.warning,
                providerCode: null,
                errorDetail: null,
              },
            });
            if (!confirmed.count) {
              const checkpoint = await tx.zaloBulkMessage.findUnique({
                where: { id: message.id },
                select: { status: true, providerMessageId: true },
              });
              if (
                checkpoint?.status === 'SENT' &&
                checkpoint.providerMessageId === result.messageId
              )
                return;
              throw new LostBulkLease();
            }
            await this.event(tx, lane, 'MESSAGE_SENT', {
              messageId: message.id,
              recipientId: recipient.id,
              rowNumber: recipient.rowNumber,
              position: message.position,
              sourceColumn: message.sourceColumn,
              kind: message.kind,
              status: 'SENT',
              providerMessageId: result.messageId,
              warning: result.warning,
            });
            if (recipient._count.messages - message.position - 1 <= 0)
              await this.finishRecipient(tx, lane, recipient, 'SUCCESS');
            if (result.warning)
              this.logger.warn(
                `Bulk send ${message.id} confirmed (${result.messageId}) with warning ${result.warning}`,
              );
          },
          { deliverable: true },
        );
        return;
      } catch (error) {
        if (error instanceof LostBulkLease || attempt >= 2) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 150 * (attempt + 1)),
        );
      }
    }
  }

  private release(lane: ZaloBulkLane, run: Run): Promise<number | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const now = await this.now(tx);
        const current = await tx.zaloBulkLane.findFirst({
          where: { id: lane.id, leaseToken: lane.leaseToken },
        });
        if (!current) return null;
        const uncertain = await tx.zaloBulkMessage.findFirst({
          where: {
            recipient: { laneId: lane.id },
            status: 'SENDING',
          },
          select: { id: true },
        });
        if (uncertain) {
          await tx.zaloBulkLane.update({
            where: { id: lane.id },
            data: {
              leaseUntil: now,
              nextActionAt: now,
              revision: { increment: 1 },
            },
          });
          return 0;
        }
        const startedAt = run.startedAt ?? now;
        const sendGap = bulkJitter(run.gapMs, this.policy.jitterRatio);
        const lookupGap = bulkJitter(
          this.policy.lookupGapMs,
          this.policy.jitterRatio,
        );
        const nextActionAt =
          run.kind === 'SEND'
            ? later(
                current.nextActionAt,
                new Date(startedAt.getTime() + sendGap),
              )
            : current.nextActionAt;
        const nextLookupAt =
          run.kind === 'LOOKUP'
            ? later(
                current.nextLookupAt,
                new Date(startedAt.getTime() + lookupGap),
              )
            : current.nextLookupAt;
        await tx.zaloBulkLane.update({
          where: { id: lane.id },
          data: {
            leaseToken: null,
            leaseUntil: null,
            revision: { increment: 1 },
            nextActionAt,
            nextLookupAt,
          },
        });
        if (run.cooldown && current.status === 'RUNNING')
          await this.event(tx, lane, 'BACKOFF', {
            code: 'BATCH_COOLDOWN',
            level: 1,
            retryAt: nextActionAt.toISOString(),
          });
        if (current.status === 'CANCELLING') {
          if (await settleLane(tx, lane.id)) this.dirty.add(lane.campaignId);
          return null;
        }
        if (current.status !== 'RUNNING') return null;
        const pending = await tx.zaloBulkRecipient.findFirst({
          where: {
            laneId: lane.id,
            status: { in: ['PENDING', 'PROCESSING'] },
          },
          select: { id: true },
        });
        if (pending)
          return Math.max(
            0,
            Math.min(nextActionAt.getTime(), nextLookupAt.getTime()) -
              now.getTime(),
          );
        const completed = await tx.zaloBulkLane.updateMany({
          where: { id: lane.id, status: 'RUNNING' },
          data: {
            status: 'COMPLETED',
            activeAccountId: null,
            completedAt: now,
            pauseReason: null,
            revision: { increment: 1 },
          },
        });
        if (completed.count) {
          this.dirty.add(lane.campaignId);
          await this.event(tx, lane, 'LANE_COMPLETED', {});
        }
        return null;
      },
      { timeout: 30_000 },
    );
  }

  private recover(lane: ZaloBulkLane): Promise<boolean> {
    return this.transact(lane, async (tx) => {
      const sending = await tx.zaloBulkMessage.findMany({
        where: { recipient: { laneId: lane.id }, status: 'SENDING' },
        include: { recipient: true },
      });
      for (const message of sending) {
        await tx.zaloBulkMessage.update({
          where: { id: message.id },
          data: { status: 'UNKNOWN', errorCode: 'SEND_OUTCOME_UNKNOWN' },
        });
        await this.event(tx, lane, 'MESSAGE_RESULT', {
          messageId: message.id,
          recipientId: message.recipientId,
          rowNumber: message.recipient.rowNumber,
          position: message.position,
          sourceColumn: message.sourceColumn,
          kind: message.kind,
          status: 'UNKNOWN',
          errorCode: 'SEND_OUTCOME_UNKNOWN',
          safeToRetry: false,
        });
        await this.finishRecipient(
          tx,
          lane,
          message.recipient,
          'UNKNOWN_ERROR',
          'SEND_OUTCOME_UNKNOWN',
        );
      }
      for (let index = 0; index < sending.length; index++)
        await this.noteFailure(tx, lane);
      return sending.length > 0;
    });
  }
}
