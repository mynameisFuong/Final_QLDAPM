import { Subject } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkSignals } from '../zalo-bulk/zalo-bulk-signals';
import {
  ZaloBulkCampaignCancelledWebhookEvent,
  ZaloBulkCampaignCompletedWebhookEvent,
  ZaloBulkCampaignPausedWebhookEvent,
  ZaloBulkCampaignStartedWebhookEvent,
  ZaloBulkMessageFailedWebhookEvent,
  ZaloBulkMessageSentWebhookEvent,
  ZaloBulkRecipientFinishedWebhookEvent,
} from '../webhook-apps/events/zalo-bulk.webhook-events';
import { ZaloBulkWebhookService } from './zalo-bulk-webhook.service';

const CAMPAIGN = {
  id: 'campaign-a',
  userId: 'user-a',
  name: 'Khuyến mãi tháng 10',
  accountId: 'account-a',
};

type Row = {
  id: bigint;
  kind: string;
  data: Record<string, unknown>;
  createdAt: Date;
  campaign: typeof CAMPAIGN;
};

function row(
  id: bigint,
  kind: string,
  data: Record<string, unknown> = {},
): Row {
  return {
    id,
    kind,
    data,
    createdAt: new Date('2026-10-22T03:00:00.000Z'),
    campaign: CAMPAIGN,
  };
}

function setup(existing: Row[] = []) {
  const store = [...existing];
  const changed = new Subject<string>();
  const prisma = {
    zaloBulkEvent: {
      findFirst: jest.fn(() =>
        Promise.resolve(
          store.length ? { id: store[store.length - 1].id } : null,
        ),
      ),
      findMany: jest.fn(
        ({ where, take }: { where: { id: { gt: bigint } }; take: number }) =>
          Promise.resolve(
            store.filter((item) => item.id > where.id.gt).slice(0, take),
          ),
      ),
    },
  };
  const webhooks = {
    started: { emit: jest.fn() },
    paused: { emit: jest.fn() },
    completed: { emit: jest.fn() },
    cancelled: { emit: jest.fn() },
    recipientFinished: { emit: jest.fn() },
    messageSent: { emit: jest.fn() },
    messageFailed: { emit: jest.fn() },
  };
  const service = new ZaloBulkWebhookService(
    prisma as unknown as PrismaService,
    { changes$: changed.asObservable() } as unknown as ZaloBulkSignals,
    webhooks.started as unknown as ZaloBulkCampaignStartedWebhookEvent,
    webhooks.paused as unknown as ZaloBulkCampaignPausedWebhookEvent,
    webhooks.completed as unknown as ZaloBulkCampaignCompletedWebhookEvent,
    webhooks.cancelled as unknown as ZaloBulkCampaignCancelledWebhookEvent,
    webhooks.recipientFinished as unknown as ZaloBulkRecipientFinishedWebhookEvent,
    webhooks.messageSent as unknown as ZaloBulkMessageSentWebhookEvent,
    webhooks.messageFailed as unknown as ZaloBulkMessageFailedWebhookEvent,
  );
  // The signal handler is fire-and-forget, so most assertions drive the drain
  // directly; one test covers the subscription wiring itself.
  const drain = () =>
    (service as unknown as { drain: () => Promise<void> }).drain();
  return { service, prisma, webhooks, store, changed, drain };
}

describe('ZaloBulkWebhookService', () => {
  it('starts at the newest row so a restart never replays old campaigns', async () => {
    const { service, webhooks, drain } = setup([row(7n, 'COMPLETED')]);

    await service.onApplicationBootstrap();
    await drain();

    expect(webhooks.completed.emit).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('delivers a campaign start with the campaign envelope', async () => {
    const { service, store, webhooks, drain } = setup();
    await service.onApplicationBootstrap();

    store.push(row(1n, 'RUNNING', { actorId: 'user-a' }));
    await drain();

    expect(webhooks.started.emit).toHaveBeenCalledWith('user-a', {
      actorId: 'user-a',
      userId: 'user-a',
      campaignId: 'campaign-a',
      campaignName: 'Khuyến mãi tháng 10',
      accountId: 'account-a',
      occurredAt: '2026-10-22T03:00:00.000Z',
    });
    service.onModuleDestroy();
  });

  it('splits a sent message from a failed one', async () => {
    const { service, store, webhooks, drain } = setup();
    await service.onApplicationBootstrap();

    store.push(
      row(1n, 'MESSAGE_SENT', { messageId: 'm1', providerMessageId: 'p1' }),
      row(2n, 'MESSAGE_RESULT', { messageId: 'm2', errorCode: 'RATE_LIMITED' }),
    );
    await drain();

    expect(webhooks.messageSent.emit).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({ messageId: 'm1', providerMessageId: 'p1' }),
    );
    expect(webhooks.messageFailed.emit).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({ messageId: 'm2', errorCode: 'RATE_LIMITED' }),
    );
    service.onModuleDestroy();
  });

  it('skips progress-only kinds but still advances past them', async () => {
    const { service, store, webhooks, prisma, drain } = setup();
    await service.onApplicationBootstrap();

    store.push(
      row(1n, 'LOOKUP_STARTED'),
      row(2n, 'MESSAGE_SENDING'),
      row(3n, 'BACKOFF'),
      row(4n, 'PAUSED', { reason: 'RATE_LIMITED' }),
    );
    await drain();

    expect(webhooks.paused.emit).toHaveBeenCalledTimes(1);
    for (const webhook of Object.values(webhooks))
      if (webhook !== webhooks.paused)
        expect(webhook.emit).not.toHaveBeenCalled();

    // A second pass must not re-read the rows it already walked past.
    prisma.zaloBulkEvent.findMany.mockClear();
    await drain();
    expect(prisma.zaloBulkEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { gt: 4n } } }),
    );
    expect(webhooks.paused.emit).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
  });

  it('drains on a campaign signal', async () => {
    const { service, store, webhooks, changed } = setup();
    await service.onApplicationBootstrap();

    store.push(row(1n, 'CANCELLED'));
    changed.next('campaign-a');
    await new Promise((resolve) => setImmediate(resolve));

    expect(webhooks.cancelled.emit).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
  });

  it('stops draining once destroyed', async () => {
    const { service, store, webhooks, changed } = setup();
    await service.onApplicationBootstrap();
    service.onModuleDestroy();

    store.push(row(1n, 'COMPLETED'));
    changed.next('campaign-a');
    await new Promise((resolve) => setImmediate(resolve));

    expect(webhooks.completed.emit).not.toHaveBeenCalled();
  });

  it('preserves the sending lane accountId in multi-nick webhook payloads', async () => {
    const { service, store, webhooks, drain } = setup();
    await service.onApplicationBootstrap();

    store.push(
      row(1n, 'MESSAGE_SENT', {
        laneId: 'lane-b',
        accountId: 'account-b',
        messageId: 'm1',
        providerMessageId: 'p1',
      }),
    );
    await drain();

    expect(webhooks.messageSent.emit).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({
        laneId: 'lane-b',
        accountId: 'account-b',
      }),
    );
    service.onModuleDestroy();
  });

  it('starts cleanly with cursor 0n if event table query fails on bootstrap', async () => {
    const { service, prisma } = setup();
    prisma.zaloBulkEvent.findFirst.mockRejectedValueOnce(new Error('no table'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
    service.onModuleDestroy();
  });
});
