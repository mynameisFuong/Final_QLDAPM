import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

const OPEN_CAMPAIGN = ['SCHEDULED', 'RUNNING', 'PAUSED', 'CANCELLING'];

export const bulkUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

export function assignLanes(workable: boolean[], laneCount: number): number[] {
  let next = 0;
  return workable.map((isWorkable, index) =>
    isWorkable ? next++ % laneCount : index % laneCount,
  );
}

const tally = (groups: { status: string; _count: { _all: number } }[]) =>
  Object.fromEntries(groups.map((g) => [g.status, g._count._all]));

export async function lockCampaign(tx: Tx, campaignId: string) {
  await tx.$queryRaw`SELECT id FROM zalo_bulk_campaigns WHERE id = ${campaignId} FOR UPDATE`;
}

export async function settleLane(tx: Tx, laneId: string) {
  const changed = await tx.zaloBulkLane.updateMany({
    where: {
      id: laneId,
      status: 'CANCELLING',
      leaseToken: null,
      recipients: { none: { messages: { some: { status: 'SENDING' } } } },
    },
    data: {
      status: 'CANCELLED',
      activeAccountId: null,
      completedAt: new Date(),
      revision: { increment: 1 },
    },
  });
  if (!changed.count) return false;
  await tx.zaloBulkMessage.updateMany({
    where: { recipient: { laneId }, status: 'PENDING' },
    data: { status: 'SKIPPED', errorCode: 'CAMPAIGN_CANCELLED' },
  });
  await tx.zaloBulkRecipient.updateMany({
    where: { laneId, status: { in: ['PENDING', 'PROCESSING'] } },
    data: {
      status: 'CANCELLED',
      errorCode: 'CAMPAIGN_CANCELLED',
      completedAt: new Date(),
    },
  });
  return true;
}

export async function refreshCampaign(tx: Tx, campaignId: string) {
  await lockCampaign(tx, campaignId);
  const campaign = await tx.zaloBulkCampaign.findUniqueOrThrow({
    where: { id: campaignId },
    select: { status: true },
  });
  if (!OPEN_CAMPAIGN.includes(campaign.status)) return;
  const lanes = await tx.zaloBulkLane.findMany({
    where: { campaignId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { status: true, pauseReason: true },
  });
  const has = (status: string) => lanes.some((lane) => lane.status === status);
  let status: string;
  let pauseReason: string | null = null;
  if (campaign.status === 'CANCELLING') {
    if (has('CANCELLING')) return;
    status = 'CANCELLED';
  } else if (has('RUNNING')) status = 'RUNNING';
  else if (has('PAUSED')) {
    status = 'PAUSED';
    pauseReason = lanes.find((lane) => lane.status === 'PAUSED')!.pauseReason;
  } else if (has('CANCELLING')) return;
  else if (has('SCHEDULED')) status = 'SCHEDULED';
  else
    status = lanes.every((lane) => lane.status === 'CANCELLED')
      ? 'CANCELLED'
      : 'COMPLETED';
  if (status === campaign.status) {
    if (status === 'PAUSED')
      await tx.zaloBulkCampaign.updateMany({
        where: { id: campaignId, status },
        data: { pauseReason },
      });
    return;
  }
  const terminal = status === 'COMPLETED' || status === 'CANCELLED';
  const changed = await tx.zaloBulkCampaign.updateMany({
    where: { id: campaignId, status: campaign.status },
    data: {
      status,
      pauseReason: status === 'PAUSED' ? pauseReason : null,
      ...(terminal ? { completedAt: new Date() } : {}),
      revision: { increment: 1 },
    },
  });
  if (!changed.count) return;
  if (status === 'PAUSED')
    await tx.zaloBulkEvent.create({
      data: {
        campaignId,
        kind: 'PAUSED',
        data: { reason: pauseReason },
      },
    });
  else if (status === 'COMPLETED')
    await tx.zaloBulkEvent.create({
      data: { campaignId, kind: 'COMPLETED', data: {} },
    });
  else if (status === 'CANCELLED') {
    const [recipients, messages] = await Promise.all([
      tx.zaloBulkRecipient.groupBy({
        by: ['status'],
        where: { campaignId },
        _count: { _all: true },
      }),
      tx.zaloBulkMessage.groupBy({
        by: ['status'],
        where: { recipient: { campaignId } },
        _count: { _all: true },
      }),
    ]);
    await tx.zaloBulkEvent.create({
      data: {
        campaignId,
        kind: 'CANCELLED',
        data: { recipients: tally(recipients), messages: tally(messages) },
      },
    });
  }
}
