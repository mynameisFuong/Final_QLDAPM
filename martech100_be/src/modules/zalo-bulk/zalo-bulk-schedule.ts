import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, ZaloBulkLane } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { bulkUniqueViolation, lockCampaign } from './zalo-bulk-lanes';
import { ZaloBulkSignals } from './zalo-bulk-signals';

type Tx = Prisma.TransactionClient;

export const BULK_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const BULK_TIMEZONE_OFFSET = '+07:00';
export const BULK_SCHEDULE_MIN_LEAD_MS = 1_000;
export const BULK_SCHEDULE_MAX_LEAD_MS = 366 * 24 * 3_600_000;
const DUE_BATCH = 64;
const LOCAL_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

export type ActivationResult = 'STARTED' | 'BUSY' | 'CHANGED';

const invalidSchedule = (message: string) =>
  new BadRequestException({ error: 'BULK_INVALID_SCHEDULE', message });

export function parseBulkSchedule(input: string, now: Date): Date {
  const match = LOCAL_TIME.exec(input.trim());
  if (!match)
    throw invalidSchedule(
      'Thời điểm hẹn phải có dạng YYYY-MM-DDTHH:mm (giờ Việt Nam) hoặc ISO 8601 có múi giờ.',
    );
  const [, year, month, day, hour, minute, second = '00', millis = '0', zone] =
    match;
  const offset =
    zone === undefined
      ? BULK_TIMEZONE_OFFSET
      : zone.toUpperCase() === 'Z'
        ? 'Z'
        : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
  const at = new Date(
    `${year}-${month}-${day}T${hour}:${minute}:${second}.${millis.padEnd(3, '0')}${offset}`,
  );
  if (Number.isNaN(at.getTime()))
    throw invalidSchedule('Thời điểm hẹn không hợp lệ.');
  if (at.getTime() < now.getTime() + BULK_SCHEDULE_MIN_LEAD_MS)
    throw invalidSchedule('Thời điểm hẹn phải ở tương lai.');
  if (at.getTime() > now.getTime() + BULK_SCHEDULE_MAX_LEAD_MS)
    throw invalidSchedule('Chỉ được hẹn tối đa 366 ngày tới.');
  return at;
}

const LOCAL_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: BULK_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function formatBulkLocal(at: Date): string {
  const part = Object.fromEntries(
    LOCAL_FORMAT.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}:${part.second}${BULK_TIMEZONE_OFFSET}`;
}

export async function databaseNow(tx: Pick<Tx, '$queryRaw'>): Promise<Date> {
  const [{ now }] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT UTC_TIMESTAMP(3) AS now`;
  return now;
}

export async function activateLane(
  tx: Tx,
  lane: ZaloBulkLane,
  now: Date,
  details: Prisma.InputJsonObject = {},
): Promise<ActivationResult> {
  const previous = await tx.zaloBulkLane.aggregate({
    where: { accountId: lane.accountId },
    _max: { nextActionAt: true },
  });
  const paced = new Date(
    Math.min(
      (previous._max.nextActionAt ?? lane.nextActionAt).getTime(),
      now.getTime() + lane.intervalMs,
    ),
  );
  let changed: Prisma.BatchPayload;
  try {
    changed = await tx.zaloBulkLane.updateMany({
      where: { id: lane.id, status: lane.status, leaseToken: null },
      data: {
        status: 'RUNNING',
        activeAccountId: lane.accountId,
        pauseReason: null,
        backoffLevel: 0,
        failureStreak: 0,
        lastErrorCode: null,
        nextActionAt: paced,
        nextLookupAt: now,
        revision: { increment: 1 },
      },
    });
  } catch (error) {
    if (bulkUniqueViolation(error)) return 'BUSY';
    throw error;
  }
  if (!changed.count) return 'CHANGED';
  await tx.zaloBulkEvent.create({
    data: {
      campaignId: lane.campaignId,
      kind: 'LANE_RUNNING',
      data: { laneId: lane.id, accountId: lane.accountId, ...details },
    },
  });
  return 'STARTED';
}

@Injectable()
export class ZaloBulkScheduler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signals: ZaloBulkSignals,
  ) {}

  async activateDue(at?: Date): Promise<number> {
    const limit = at ?? null;
    const due = await this.prisma.$queryRaw<
      { id: string; account_id: string }[]
    >`
      SELECT l.id, l.account_id FROM zalo_bulk_lanes l
      JOIN zalo_bulk_campaigns bc ON bc.id = l.campaign_id
      JOIN (
        SELECT il.account_id, MIN(il.scheduled_at) AS first_at
        FROM zalo_bulk_lanes il
        JOIN zalo_bulk_campaigns ic ON ic.id = il.campaign_id
        WHERE il.status = 'SCHEDULED'
          AND ic.status IN ('SCHEDULED', 'RUNNING')
          AND il.scheduled_at <= COALESCE(${limit}, UTC_TIMESTAMP(3))
        GROUP BY il.account_id
      ) f ON f.account_id = l.account_id AND f.first_at = l.scheduled_at
      JOIN zalo_personal_connections c ON c.id = l.account_id
      WHERE l.status = 'SCHEDULED'
        AND bc.status IN ('SCHEDULED', 'RUNNING')
        AND l.lease_token IS NULL
        AND c.status = 'CONNECTED'
        AND NOT EXISTS (
          SELECT 1 FROM zalo_bulk_lanes b WHERE b.active_account_id = l.account_id
        )
      ORDER BY l.scheduled_at, l.created_at, l.position
      LIMIT ${DUE_BATCH}`;
    if (!due.length) return 0;
    const now = limit ?? (await databaseNow(this.prisma));
    let started = 0;
    const taken = new Set<string>();
    for (const { id, account_id: account } of due) {
      if (taken.has(account)) continue;
      const campaignId = await this.activate(id, now);
      if (!campaignId) continue;
      taken.add(account);
      started++;
      this.signals.publish(campaignId);
    }
    if (started) this.signals.wake();
    return started;
  }

  private activate(id: string, now: Date): Promise<string | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const lane = await tx.zaloBulkLane.findFirst({
          where: { id, status: 'SCHEDULED', leaseToken: null },
        });
        if (!lane) return null;
        await lockCampaign(tx, lane.campaignId);
        const campaign = await tx.zaloBulkCampaign.findUniqueOrThrow({
          where: { id: lane.campaignId },
          select: { status: true },
        });
        if (!['SCHEDULED', 'RUNNING'].includes(campaign.status)) return null;
        const result = await activateLane(tx, lane, now, {
          scheduled: true,
          scheduledAt: lane.scheduledAt?.toISOString() ?? null,
          delayMs: Math.max(
            0,
            now.getTime() - (lane.scheduledAt?.getTime() ?? now.getTime()),
          ),
        });
        if (result !== 'STARTED') return null;
        if (campaign.status !== 'RUNNING') {
          await tx.zaloBulkCampaign.update({
            where: { id: lane.campaignId },
            data: {
              status: 'RUNNING',
              pauseReason: null,
              revision: { increment: 1 },
            },
          });
          await tx.zaloBulkEvent.create({
            data: {
              campaignId: lane.campaignId,
              kind: 'RUNNING',
              data: { scheduled: true },
            },
          });
        }
        return lane.campaignId;
      },
      { timeout: 30_000 },
    );
  }
}
