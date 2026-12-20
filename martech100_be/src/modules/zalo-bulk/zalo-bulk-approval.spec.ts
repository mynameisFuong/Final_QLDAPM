import * as bcrypt from 'bcrypt';
import { ZaloBulkService } from './zalo-bulk.service';

async function fixture() {
  let now = new Date('2026-11-20T00:00:00.000Z');
  const campaign = {
    id: 'campaign',
    userId: 'actor',
    name: 'Example',
    status: 'DRAFT',
    total: 1,
    revision: 1,
    fingerprint: 'first-payload',
    lanes: [{ accountId: 'account', revision: 0 }],
    scheduledAt: null,
  };
  const passwordHash = await bcrypt.hash('fixture-password', 4);
  let approval: Record<string, unknown> | undefined;
  const tx = {
    $queryRaw: jest.fn().mockImplementation(async () => [{ now }]),
    organizationMember: {
      findUnique: jest.fn().mockResolvedValue({ role: 'ADMIN' }),
    },
    mcpOrganizationSource: { count: jest.fn().mockResolvedValue(2) },
    user: { findUnique: jest.fn().mockResolvedValue({ passwordHash }) },
    zaloBulkCampaign: {
      findFirst: jest.fn(async () => campaign),
      findFirstOrThrow: jest.fn(async () => campaign),
      findUniqueOrThrow: jest.fn(async () => campaign),
      updateMany: jest.fn(async ({ data }) => {
        campaign.status = data.status;
        campaign.revision++;
        return { count: 1 };
      }),
      update: jest.fn(async () => {
        campaign.status = 'SCHEDULED';
        campaign.revision++;
      }),
    },
    zaloBulkLane: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn(async ({ where }) =>
        where.status === 'CANCELLING' ? [] : campaign.lanes,
      ),
    },
    zaloBulkEvent: { create: jest.fn() },
    zaloBulkRecipient: { groupBy: jest.fn().mockResolvedValue([]) },
    zaloBulkMessage: { groupBy: jest.fn().mockResolvedValue([]) },
    zaloBulkApproval: {
      create: jest.fn(async ({ data }) => {
        approval = {
          id: 'approval',
          ...data,
          scheduledAt: data.scheduledAt && new Date(data.scheduledAt),
        };
        return approval;
      }),
      findFirst: jest.fn(async ({ where }) =>
        Object.entries(where).every(([key, value]) => approval?.[key] === value)
          ? approval
          : null,
      ),
      update: jest.fn(async ({ data }) => {
        Object.assign(approval!, data);
      }),
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
  };
  const signals = { publish: jest.fn(), wake: jest.fn() };
  const service = new ZaloBulkService(
    prisma as never,
    {} as never,
    {} as never,
    {
      get: (key: string) =>
        key === 'ZALO_BULK_WORKER_ENABLED' ? 'true' : undefined,
    } as never,
    signals as never,
    { isReady: true } as never,
  );
  jest
    .spyOn(service, 'summary')
    .mockImplementation(async () => ({ status: campaign.status }) as never);
  const intent = {
    orgId: 'org-a',
    action: 'schedule' as const,
    scheduledAt: '2026-11-20T02:00:00.000Z',
  };
  const approve = async () => {
    const preview = await service.previewApproval('actor', 'campaign', intent);
    await service.createApproval('actor', 'campaign', {
      ...intent,
      snapshot: preview.snapshot,
      password: 'fixture-password',
    });
  };
  return {
    tx,
    campaign,
    service,
    intent,
    approve,
    expire: () => {
      now = new Date('2026-11-20T00:06:00.000Z');
    },
  };
}

it('requires the displayed snapshot and password and consumes a matching approval exactly once', async () => {
  const f = await fixture();
  const { snapshot } = await f.service.previewApproval(
    'actor',
    'campaign',
    f.intent,
  );
  await expect(
    f.service.createApproval('actor', 'campaign', {
      ...f.intent,
      snapshot,
      password: 'wrong',
    }),
  ).rejects.toMatchObject({ status: 403 });
  await f.approve();
  const proof = { id: 'approval', orgId: f.intent.orgId };
  await expect(
    f.service.schedule('actor', 'campaign', f.intent.scheduledAt, {
      ...proof,
      orgId: 'org-b',
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    f.service.cancel('actor', 'campaign', proof),
  ).rejects.toMatchObject({ status: 403 });
  await f.service.schedule('actor', 'campaign', f.intent.scheduledAt, proof);
  await f.service.schedule('actor', 'campaign', f.intent.scheduledAt, proof);
  expect(f.tx.zaloBulkCampaign.update).toHaveBeenCalledTimes(1);
  expect(f.tx.zaloBulkApproval.update).toHaveBeenCalledTimes(1);
});

it.each(['expired', 'changed', 'revoked', 'rescheduled'])(
  'refuses a %s approval before scheduling',
  async (reason) => {
    const f = await fixture();
    await f.approve();
    if (reason === 'expired') f.expire();
    if (reason === 'changed') f.campaign.fingerprint = 'other-payload';
    if (reason === 'revoked')
      f.tx.organizationMember.findUnique.mockResolvedValue(null);
    const when =
      reason === 'rescheduled'
        ? '2026-11-20T03:00:00.000Z'
        : f.intent.scheduledAt;
    await expect(
      f.service.schedule('actor', 'campaign', when, {
        id: 'approval',
        orgId: 'org-a',
      }),
    ).rejects.toMatchObject({
      status: reason === 'revoked' ? 403 : 409,
    });
    expect(f.tx.zaloBulkCampaign.update).not.toHaveBeenCalled();
    expect(f.tx.zaloBulkApproval.update).not.toHaveBeenCalled();
  },
);

it('cancels through an approved intent and ignores a replay after cancellation', async () => {
  const f = await fixture();
  const intent = { orgId: 'org-a', action: 'cancel' as const };
  const { snapshot } = await f.service.previewApproval(
    'actor',
    'campaign',
    intent,
  );
  await f.service.createApproval('actor', 'campaign', {
    ...intent,
    snapshot,
    password: 'fixture-password',
  });
  const proof = { id: 'approval', orgId: 'org-a' };
  await expect(f.service.cancel('actor', 'campaign', proof)).resolves.toEqual({
    status: 'CANCELLED',
  });
  await expect(f.service.cancel('actor', 'campaign', proof)).resolves.toEqual({
    status: 'CANCELLED',
  });
  expect(f.tx.zaloBulkApproval.update).toHaveBeenCalledTimes(1);
  expect(
    f.tx.zaloBulkEvent.create.mock.calls.filter(
      ([event]) => event.data.kind === 'CANCEL_REQUESTED',
    ),
  ).toHaveLength(1);
});
