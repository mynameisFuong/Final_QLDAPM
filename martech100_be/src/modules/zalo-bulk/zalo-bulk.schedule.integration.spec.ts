import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { Workbook } from 'exceljs';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkScheduler } from './zalo-bulk-schedule';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

jest.setTimeout(180_000);
const testUrl = process.env.ZALO_BULK_TEST_DATABASE_URL;
const integration = testUrl ? describe : describe.skip;
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
let testNumber = 0;

class ClockedService extends ZaloBulkService {
  clock = new Date();
  protected now() {
    return Promise.resolve(this.clock);
  }
}

integration(
  'bulk campaign scheduling on a separately provisioned *_test database',
  () => {
    let db: PrismaClient;
    let service: ClockedService;
    let worker: ZaloBulkWorker;
    let scheduler: ZaloBulkScheduler;
    let owner: string;
    let nicks: string[];
    const owners: string[] = [];
    const sent: { account: string; uid: string; text: string; at: number }[] =
      [];
    const workbook = new ZaloBulkWorkbookService(testUrl);
    const signals = new ZaloBulkSignals();
    const adapter = {
      ready: jest.fn(),
      lookup: jest.fn(),
      send: jest.fn(),
      sendImage: jest.fn(),
      prepare: jest.fn(),
    };

    beforeAll(async () => {
      const url = new URL(testUrl!);
      if (
        url.protocol !== 'mysql:' ||
        !/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname) ||
        testUrl === process.env.DATABASE_URL ||
        !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        ['3306', '3308', ''].includes(url.port)
      )
        throw new Error('Use a separately provisioned local *_test database.');
      db = new PrismaClient({ datasources: { db: { url: testUrl } } });
      await db.$connect();
    });

    beforeEach(async () => {
      jest.resetAllMocks();
      testNumber++;
      sent.length = 0;
      owner = randomUUID();
      owners.push(owner);
      await db.user.create({
        data: {
          id: owner,
          username: owner,
          email: `${owner}@test.invalid`,
          passwordHash: 'not-used',
          role: 'admin',
        },
      });
      nicks = [];
      for (let index = 0; index < 3; index++) {
        const id = randomUUID();
        await db.zaloPersonalConnection.create({
          data: {
            id,
            userId: owner,
            status: 'CONNECTED',
            connectionId: randomUUID(),
            displayName: `Nick ${index + 1}`,
          },
        });
        nicks.push(id);
      }
      adapter.ready.mockResolvedValue('session');
      adapter.lookup.mockImplementation(
        async (_session: string, phone: string) => ({
          userId: phone.replace(/\D/g, ''),
          displayName: 'Khách',
        }),
      );
      adapter.send.mockImplementation(
        async (_owner: string, account: string, uid: string, text: string) => {
          sent.push({ account, uid, text, at: sent.length });
          return { messageId: `m-${sent.length}`, warning: null };
        },
      );
      const enabled = { get: () => 'true' } as unknown as ConfigService;
      service = new ClockedService(
        db as PrismaService,
        workbook,
        adapter as unknown as ZaloBulkAdapter,
        enabled,
        signals,
      );
      service.clock = new Date(Date.UTC(2020, 0, 1) - testNumber * WEEK);
      scheduler = new ZaloBulkScheduler(db as PrismaService, signals);
      worker = new ZaloBulkWorker(
        db as PrismaService,
        adapter as unknown as ZaloBulkAdapter,
        service,
        signals,
        scheduler,
      );
    });

    afterAll(async () => {
      if (!db) return;
      const ids = (
        await db.zaloBulkCampaign.findMany({
          where: { userId: { in: owners } },
          select: { id: true },
        })
      ).map((campaign) => campaign.id);
      await db.zaloBulkMessage.deleteMany({
        where: { recipient: { campaignId: { in: ids } } },
      });
      await db.zaloBulkEvent.deleteMany({ where: { campaignId: { in: ids } } });
      await db.zaloBulkRecipient.deleteMany({
        where: { campaignId: { in: ids } },
      });
      await db.zaloBulkLane.deleteMany({ where: { campaignId: { in: ids } } });
      await db.zaloBulkSource.deleteMany({
        where: { campaignId: { in: ids } },
      });
      await db.zaloBulkCampaign.deleteMany({ where: { id: { in: ids } } });
      await db.zaloPersonalConnection.deleteMany({
        where: { userId: { in: owners } },
      });
      await db.user.deleteMany({ where: { id: { in: owners } } });
      await db.$disconnect();
    });

    const at = (hours: number) =>
      new Date(service.clock.getTime() + hours * HOUR);
    const iso = (hours: number) => at(hours).toISOString();

    let phoneCounter = 0;
    async function create(
      accountIds: string[],
      options: { customers?: number; scheduledAt?: string; name?: string } = {},
    ) {
      const book = new Workbook();
      const sheet = book.addWorksheet('Customers');
      sheet.addRow(['SĐT', 'Tin nhắn 1', 'Tin nhắn 2']);
      const label = options.name ?? 'campaign';
      for (let index = 0; index < (options.customers ?? 2); index++)
        sheet.addRow([
          `0912${String(100000 + ++phoneCounter)}`,
          `${label}-${index}-a`,
          `${label}-${index}-b`,
        ]);
      const buffer = Buffer.from(await book.xlsx.writeBuffer());
      return service.import(
        owner,
        {
          requestId: randomUUID(),
          accountIds,
          name: options.name ?? 'Chiến dịch hẹn giờ',
          intervalMs: 10_000,
          scheduledAt: options.scheduledAt,
        },
        { buffer, size: buffer.length, originalname: 'khach hang.xlsx' },
      );
    }

    const lanesOf = (campaignId: string) =>
      db.zaloBulkLane.findMany({
        where: { campaignId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
    const campaignOf = (id: string) =>
      db.zaloBulkCampaign.findUniqueOrThrow({ where: { id } });
    const active = () =>
      db.zaloBulkLane.count({ where: { activeAccountId: { in: nicks } } });

    async function drive(campaignIds: string[], rounds = 30) {
      for (let round = 0; round < rounds; round++) {
        await db.$executeRaw(
          Prisma.sql`UPDATE zalo_bulk_messages m JOIN zalo_bulk_recipients r ON r.id = m.recipient_id SET m.attempted_at = NOW(3) - INTERVAL 5 MINUTE WHERE m.attempted_at IS NOT NULL AND r.campaign_id IN (${Prisma.join(campaignIds)})`,
        );
        const live = await db.zaloBulkLane.findMany({
          where: { campaignId: { in: campaignIds }, status: 'RUNNING' },
        });
        if (!live.length) return;
        await db.zaloBulkLane.updateMany({
          where: { id: { in: live.map((lane) => lane.id) } },
          data: { nextActionAt: new Date(0), nextLookupAt: new Date(0) },
        });
        await Promise.all(
          live.map((lane) =>
            (
              worker as unknown as { process(id: string): Promise<void> }
            ).process(lane.id),
          ),
        );
      }
    }

    it('creates a scheduled campaign, stores the time in UTC and reports it in Vietnam time', async () => {
      const local = new Date(service.clock.getTime() + 24 * HOUR + 141);
      const { campaign } = await create([nicks[0]], {
        scheduledAt: local.toISOString(),
      });
      expect(campaign).toMatchObject({
        status: 'SCHEDULED',
        timezone: 'Asia/Ho_Chi_Minh',
        scheduledAt: local,
      });
      expect(campaign.scheduledAtLocal).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/,
      );
      expect(new Date(campaign.scheduledAtLocal!).getTime()).toBe(
        Math.floor(local.getTime() / 1000) * 1000,
      );
      expect((await lanesOf(campaign.id)).map((lane) => lane.status)).toEqual([
        'SCHEDULED',
      ]);
      expect((await campaignOf(campaign.id)).scheduledAt).toEqual(local);
      const event = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: campaign.id, kind: 'SCHEDULED' },
      });
      expect(event.data).toMatchObject({
        scheduledAt: local.toISOString(),
        timezone: 'Asia/Ho_Chi_Minh',
        previousScheduledAt: null,
      });
      expect(await active()).toBe(0);
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('accepts a wall-clock time without an offset as Asia/Ho_Chi_Minh', async () => {
      service.clock = new Date('2019-12-24T01:00:00Z');
      const { campaign } = await create([nicks[0]], {
        scheduledAt: '2019-12-25T09:00',
      });
      expect(campaign.scheduledAt).toEqual(new Date('2019-12-25T02:00:00Z'));
      expect(campaign.scheduledAtLocal).toBe('2019-12-25T09:00:00+07:00');
    });

    it('rejects a bad schedule before any workbook work and keeps nothing', async () => {
      await expect(
        create([nicks[0]], { scheduledAt: '2000-01-01T09:00' }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        create([nicks[0]], { scheduledAt: 'mai 9 giờ' }),
      ).rejects.toMatchObject({ status: 400 });
      expect(
        await db.zaloBulkCampaign.count({ where: { userId: owner } }),
      ).toBe(0);
    });

    it('fires only when the time arrives, then sends everything and completes', async () => {
      const { campaign } = await create([nicks[0]], {
        scheduledAt: iso(2),
        customers: 3,
      });
      expect(await scheduler.activateDue(at(1))).toBe(0);
      expect(await scheduler.activateDue(at(1.99))).toBe(0);
      expect((await lanesOf(campaign.id))[0].status).toBe('SCHEDULED');
      expect(adapter.send).not.toHaveBeenCalled();
      expect(await scheduler.activateDue(at(2.0001))).toBe(1);
      expect((await campaignOf(campaign.id)).status).toBe('RUNNING');
      expect((await lanesOf(campaign.id))[0]).toMatchObject({
        status: 'RUNNING',
        activeAccountId: nicks[0],
      });
      expect(await scheduler.activateDue(at(2.1))).toBe(0);
      await drive([campaign.id]);
      expect(await service.summary(owner, campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 3 },
        messageCounts: { SENT: 6 },
      });
      expect(await active()).toBe(0);
      const started = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: campaign.id, kind: 'LANE_RUNNING' },
      });
      expect(started.data).toMatchObject({ scheduled: true });
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: campaign.id, kind: 'RUNNING' },
        }),
      ).toBe(1);
    });

    it('runs two campaigns of the same nick one after the other in schedule order', async () => {
      const first = await create([nicks[0]], {
        scheduledAt: iso(1),
        name: 'first',
      });
      const second = await create([nicks[0]], {
        scheduledAt: iso(1),
        name: 'second',
      });
      const third = await create([nicks[0]], {
        scheduledAt: iso(0.5),
        name: 'third',
      });
      const ids = [first, second, third].map((item) => item.campaign.id);
      expect(await scheduler.activateDue(at(1.5))).toBe(1);
      expect((await lanesOf(third.campaign.id))[0].status).toBe('RUNNING');
      expect(await active()).toBe(1);
      const waiting = await service.summary(owner, second.campaign.id);
      expect(waiting.status).toBe('SCHEDULED');
      expect(waiting.lanes[0].queue).toEqual({
        position: 2,
        blockedBy: { campaignId: third.campaign.id, name: 'third' },
      });
      expect(await scheduler.activateDue(at(1.6))).toBe(0);
      await drive(ids);
      expect(await scheduler.activateDue(at(1.7))).toBe(1);
      expect((await lanesOf(first.campaign.id))[0].status).toBe('RUNNING');
      expect(await active()).toBe(1);
      await drive(ids);
      expect(await scheduler.activateDue(at(1.8))).toBe(1);
      expect((await lanesOf(second.campaign.id))[0].status).toBe('RUNNING');
      await drive(ids);
      for (const id of ids)
        expect((await service.summary(owner, id)).status).toBe('COMPLETED');
      const order = sent.map((message) => message.text.split('-')[0]);
      const collapsed = order.filter(
        (label, index) => label !== order[index - 1],
      );
      expect(collapsed).toEqual(['third', 'first', 'second']);
      expect(await active()).toBe(0);
    });

    it('starts campaigns of different nicks together, in parallel', async () => {
      const left = await create([nicks[0]], {
        scheduledAt: iso(1),
        name: 'left',
      });
      const right = await create([nicks[1]], {
        scheduledAt: iso(1),
        name: 'right',
      });
      expect(await scheduler.activateDue(at(1.1))).toBe(2);
      expect(await active()).toBe(2);
      await drive([left.campaign.id, right.campaign.id], 5);
      expect(new Set(sent.map((message) => message.account))).toEqual(
        new Set([nicks[0], nicks[1]]),
      );
    });

    it('promotes the head of every nick queue in one pass without starving later nicks', async () => {
      const heads = [
        await create([nicks[0]], { scheduledAt: iso(1), name: 'a1' }),
        await create([nicks[0]], { scheduledAt: iso(1), name: 'a2' }),
        await create([nicks[0]], { scheduledAt: iso(1), name: 'a3' }),
        await create([nicks[1]], { scheduledAt: iso(1.2), name: 'b1' }),
      ];
      expect(await scheduler.activateDue(at(2))).toBe(2);
      const statuses = await Promise.all(
        heads.map(async (item) => (await lanesOf(item.campaign.id))[0].status),
      );
      expect(statuses).toEqual([
        'RUNNING',
        'SCHEDULED',
        'SCHEDULED',
        'RUNNING',
      ]);
    });

    it('splits a multi-nick campaign: free nicks start, the busy nick waits and joins later', async () => {
      const busy = await create([nicks[1]], {
        scheduledAt: iso(1),
        name: 'busy',
      });
      await scheduler.activateDue(at(1.1));
      const wide = await create(nicks, {
        scheduledAt: iso(1.2),
        customers: 6,
        name: 'wide',
      });
      expect(await scheduler.activateDue(at(1.3))).toBe(2);
      expect(
        (await lanesOf(wide.campaign.id)).map((lane) => lane.status),
      ).toEqual(['RUNNING', 'SCHEDULED', 'RUNNING']);
      expect((await campaignOf(wide.campaign.id)).status).toBe('RUNNING');
      await drive([busy.campaign.id, wide.campaign.id]);
      expect(await scheduler.activateDue(at(1.4))).toBe(1);
      await drive([busy.campaign.id, wide.campaign.id]);
      expect(await service.summary(owner, wide.campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 6 },
      });
      expect(
        await db.zaloBulkRecipient.count({
          where: { campaignId: wide.campaign.id, status: 'SUCCESS' },
        }),
      ).toBe(6);
    });

    it('lets two scheduler instances race for the same due lane and starts it exactly once', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      const other = new ZaloBulkScheduler(db as PrismaService, signals);
      const results = await Promise.all([
        scheduler.activateDue(at(2)),
        other.activateDue(at(2)),
        scheduler.activateDue(at(2)),
      ]);
      expect(results.reduce((total, count) => total + count, 0)).toBe(1);
      expect(await active()).toBe(1);
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: campaign.id, kind: 'LANE_RUNNING' },
        }),
      ).toBe(1);
    });

    it('never double-books a nick when two campaigns become due in two instances at once', async () => {
      await create([nicks[0]], { scheduledAt: iso(1), name: 'x' });
      await create([nicks[0]], { scheduledAt: iso(1), name: 'y' });
      const other = new ZaloBulkScheduler(db as PrismaService, signals);
      const results = await Promise.all([
        scheduler.activateDue(at(2)),
        other.activateDue(at(2)),
      ]);
      expect(results.reduce((total, count) => total + count, 0)).toBe(1);
      expect(await active()).toBe(1);
    });

    it('lets the owner change the time, and an earlier-due schedule no longer fires', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      const moved = await service.schedule(owner, campaign.id, iso(5));
      expect(moved).toMatchObject({ status: 'SCHEDULED' });
      expect(moved.scheduledAt).toEqual(at(5));
      expect((await lanesOf(campaign.id))[0].scheduledAt).toEqual(at(5));
      expect(await scheduler.activateDue(at(2))).toBe(0);
      expect(await scheduler.activateDue(at(5.01))).toBe(1);
      const event = await db.zaloBulkEvent.findMany({
        where: { campaignId: campaign.id, kind: 'SCHEDULED' },
        orderBy: { id: 'asc' },
      });
      expect(event).toHaveLength(2);
      expect(event[1].data).toMatchObject({ previousScheduledAt: iso(1) });
    });

    it('refuses a past time and a time change once the campaign has started', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      await expect(
        service.schedule(owner, campaign.id, iso(-1)),
      ).rejects.toMatchObject({ status: 400 });
      await scheduler.activateDue(at(2));
      await expect(
        service.schedule(owner, campaign.id, iso(9)),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        service.unschedule(owner, campaign.id),
      ).rejects.toMatchObject({
        status: 409,
      });
    });

    it('schedules a draft, cancels the schedule back to a draft, and can schedule again', async () => {
      const { campaign } = await create([nicks[0]]);
      expect(campaign.status).toBe('DRAFT');
      expect(await service.schedule(owner, campaign.id, iso(3))).toMatchObject({
        status: 'SCHEDULED',
      });
      const cancelled = await service.unschedule(owner, campaign.id);
      expect(cancelled).toMatchObject({ status: 'DRAFT', scheduledAt: null });
      expect((await lanesOf(campaign.id))[0]).toMatchObject({
        status: 'DRAFT',
        scheduledAt: null,
      });
      expect(await scheduler.activateDue(at(4))).toBe(0);
      expect(await service.unschedule(owner, campaign.id)).toMatchObject({
        status: 'DRAFT',
      });
      expect(await service.schedule(owner, campaign.id, iso(6))).toMatchObject({
        status: 'SCHEDULED',
      });
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: campaign.id, kind: 'SCHEDULE_CANCELLED' },
        }),
      ).toBe(1);
    });

    it('pauses a scheduled campaign without taking the nick, and resumes it onto the same time', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      const paused = await service.pause(owner, campaign.id);
      expect(paused).toMatchObject({ status: 'PAUSED' });
      expect((await lanesOf(campaign.id))[0]).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'SCHEDULE_PAUSED',
        activeAccountId: null,
      });
      expect(await scheduler.activateDue(at(2))).toBe(0);
      const other = await create([nicks[0]], {
        scheduledAt: iso(1.5),
        name: 'other',
      });
      expect(await scheduler.activateDue(at(2))).toBe(1);
      expect((await lanesOf(other.campaign.id))[0].status).toBe('RUNNING');
      await drive([other.campaign.id]);
      const resumed = await service.start(owner, campaign.id, 'PAUSED');
      expect(resumed).toMatchObject({ status: 'SCHEDULED' });
      expect((await lanesOf(campaign.id))[0]).toMatchObject({
        status: 'SCHEDULED',
        pauseReason: null,
      });
      expect((await lanesOf(campaign.id))[0].scheduledAt).toEqual(at(1));
      expect(await scheduler.activateDue(at(2.5))).toBe(1);
      await drive([campaign.id]);
      expect((await service.summary(owner, campaign.id)).status).toBe(
        'COMPLETED',
      );
    });

    it('keeps a paused campaign waiting for a future time after it is resumed', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(10) });
      await service.pause(owner, campaign.id);
      await service.start(owner, campaign.id, 'PAUSED');
      expect(await scheduler.activateDue(at(1))).toBe(0);
      expect((await campaignOf(campaign.id)).status).toBe('SCHEDULED');
      expect(await scheduler.activateDue(at(10.01))).toBe(1);
    });

    it('cancels a scheduled campaign, frees the queue and leaves the audit trail', async () => {
      const first = await create([nicks[0]], {
        scheduledAt: iso(1),
        name: 'first',
      });
      const second = await create([nicks[0]], {
        scheduledAt: iso(1.1),
        name: 'second',
      });
      const cancelled = await service.cancel(owner, first.campaign.id);
      expect(cancelled).toMatchObject({
        status: 'CANCELLED',
        counts: { CANCELLED: 2 },
      });
      expect(await scheduler.activateDue(at(2))).toBe(1);
      expect((await lanesOf(second.campaign.id))[0].status).toBe('RUNNING');
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: first.campaign.id, kind: 'CANCELLED' },
        }),
      ).toBe(1);
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('sends right away when asked, or queues behind a running campaign of the same nick', async () => {
      const running = await create([nicks[0]], { name: 'running' });
      await service.start(owner, running.campaign.id);
      const later = await create([nicks[0]], { name: 'later' });
      const queued = await service.start(owner, later.campaign.id);
      expect(queued).toMatchObject({ status: 'SCHEDULED' });
      expect(queued.lanes[0].queue).toMatchObject({
        position: 1,
        blockedBy: { campaignId: running.campaign.id },
      });
      await db.zaloBulkLane.updateMany({
        where: { campaignId: later.campaign.id },
        data: { scheduledAt: at(0) },
      });
      expect(await scheduler.activateDue(at(1))).toBe(0);
      await drive([running.campaign.id]);
      expect(await scheduler.activateDue(at(1))).toBe(1);
      await drive([later.campaign.id]);
      expect((await service.summary(owner, later.campaign.id)).status).toBe(
        'COMPLETED',
      );
    });

    it('starts a scheduled campaign immediately on request, replacing its time', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(20) });
      const started = await service.start(owner, campaign.id, 'DRAFT');
      expect(started.status).toBe('RUNNING');
      expect(await scheduler.activateDue(at(21))).toBe(0);
    });

    it('survives a backend restart: fresh instances pick the schedule up and a missed time runs late', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      const restarted = new ZaloBulkScheduler(
        db as PrismaService,
        new ZaloBulkSignals(),
      );
      expect(await restarted.activateDue(at(0.5))).toBe(0);
      expect(await restarted.activateDue(at(30))).toBe(1);
      const event = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: campaign.id, kind: 'LANE_RUNNING' },
      });
      expect(event.data).toMatchObject({
        scheduled: true,
        delayMs: 29 * HOUR,
      });
      expect((await campaignOf(campaign.id)).status).toBe('RUNNING');
    });

    it('does not take a nick that is offline, and takes it as soon as it reconnects', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      await db.zaloPersonalConnection.update({
        where: { id: nicks[0] },
        data: { status: 'DISCONNECTED' },
      });
      expect(await scheduler.activateDue(at(2))).toBe(0);
      expect((await lanesOf(campaign.id))[0].status).toBe('SCHEDULED');
      await db.zaloPersonalConnection.update({
        where: { id: nicks[0] },
        data: { status: 'CONNECTED' },
      });
      expect(await scheduler.activateDue(at(2.1))).toBe(1);
    });

    it('is driven by the worker tick against the database clock', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      await db.$executeRawUnsafe(
        'UPDATE zalo_bulk_lanes SET scheduled_at = NOW(3) - INTERVAL 2 SECOND WHERE campaign_id = ?',
        campaign.id,
      );
      await worker.tick();
      await worker.onModuleDestroy();
      expect((await lanesOf(campaign.id))[0]).toMatchObject({
        status: 'RUNNING',
        activeAccountId: nicks[0],
      });
      expect((await campaignOf(campaign.id)).status).toBe('RUNNING');
    });

    it('keeps the original workbook for download and for audit', async () => {
      const { campaign } = await create([nicks[0]], { scheduledAt: iso(1) });
      const source = await service.source(owner, campaign.id);
      expect(source.fileName).toBe('khach hang.xlsx');
      const reread = new Workbook();
      await reread.xlsx.load(source.data as never);
      expect(reread.worksheets[0].getCell('A1').value).toBe('SĐT');
      const row = await db.zaloBulkSource.findUniqueOrThrow({
        where: { campaignId: campaign.id },
      });
      expect(row.size).toBe(source.data.length);
      await expect(
        service.source(randomUUID(), campaign.id),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('lists the per-nick queue with the running campaign first', async () => {
      const running = await create([nicks[0]], { name: 'running' });
      await service.start(owner, running.campaign.id);
      await create([nicks[0]], { scheduledAt: iso(2), name: 'next' });
      await create([nicks[0]], { scheduledAt: iso(3), name: 'last' });
      await create([nicks[1]], { scheduledAt: iso(1), name: 'other nick' });
      const queue = await service.queue(owner);
      expect(queue.timezone).toBe('Asia/Ho_Chi_Minh');
      const first = queue.accounts.find(
        (entry) => entry.accountId === nicks[0],
      )!;
      expect(first.accountName).toBe('Nick 1');
      expect(first.active).toMatchObject({
        name: 'running',
        status: 'RUNNING',
      });
      expect(first.queued).toHaveLength(2);
      expect(
        (first.queued as { position: number }[]).map((item) => item.position),
      ).toEqual([1, 2]);
      const second = queue.accounts.find(
        (entry) => entry.accountId === nicks[1],
      )!;
      expect(second.active).toBeNull();
      expect(second.queued).toHaveLength(1);
    });

    it('refuses scheduling while the worker is switched off', async () => {
      const disabled = new ClockedService(
        db as PrismaService,
        workbook,
        adapter as unknown as ZaloBulkAdapter,
        { get: () => 'false' } as unknown as ConfigService,
        signals,
      );
      const { campaign } = await create([nicks[0]]);
      await expect(
        disabled.schedule(owner, campaign.id, iso(2)),
      ).rejects.toMatchObject({ status: 503 });
    });
  },
);
