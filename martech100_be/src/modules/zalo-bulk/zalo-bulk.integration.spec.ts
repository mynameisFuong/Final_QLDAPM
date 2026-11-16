import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { Workbook } from 'exceljs';
import { filter, firstValueFrom, skip, take } from 'rxjs';
import { ZaloApiError } from 'zca-js';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ImportZaloBulkDto } from './zalo-bulk.dto';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { BulkProviderError } from './zalo-bulk.types';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';
import { ZaloBulkAssetStore } from './zalo-bulk-assets';
import {
  FixtureCell,
  jpegImage,
  pictureWorkbook,
  pngImage,
} from '../../test-setup/zalo-bulk-xlsx';

jest.setTimeout(120_000);
const testUrl = process.env.ZALO_BULK_TEST_DATABASE_URL;
const integration = testUrl ? describe : describe.skip;

integration(
  'bulk durable workflow on a separately provisioned *_test database',
  () => {
    let db: PrismaClient, service: ZaloBulkService, worker: ZaloBulkWorker;
    let owner: string, accountId: string;
    const owners: string[] = [];
    const workbook = new ZaloBulkWorkbookService(testUrl);
    const adapter = {
      ready: jest.fn(),
      lookup: jest.fn(),
      send: jest.fn(),
      sendImage: jest.fn(),
      prepare: jest.fn(),
    };
    const enabled = { get: () => 'true' } as unknown as ConfigService;
    const signals = new ZaloBulkSignals();

    beforeAll(async () => {
      const url = new URL(testUrl!);
      if (
        url.protocol !== 'mysql:' ||
        !/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname) ||
        testUrl === process.env.DATABASE_URL ||
        !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        ['3306', '3308', ''].includes(url.port)
      )
        throw new Error(
          'Use a separately provisioned local *_test database, not ports 3306/3308 or DATABASE_URL.',
        );
      db = new PrismaClient({ datasources: { db: { url: testUrl } } });
      await db.$connect();
    });
    beforeEach(async () => {
      jest.restoreAllMocks();
      jest.resetAllMocks();
      owner = randomUUID();
      accountId = randomUUID();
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
      await db.zaloPersonalConnection.create({
        data: {
          id: accountId,
          userId: owner,
          status: 'CONNECTED',
          connectionId: randomUUID(),
        },
      });
      adapter.ready.mockResolvedValue('session');
      adapter.lookup.mockImplementation(
        async (_session: string, phone: string) => ({
          userId: phone.replace(/\D/g, ''),
          displayName: 'Test contact',
        }),
      );
      let sequence = 0;
      adapter.send.mockImplementation(async () => ({
        messageId: `confirmed-${++sequence}`,
        warning: null,
      }));
      adapter.sendImage.mockImplementation(async () => ({
        messageId: `photo-${++sequence}`,
        warning: null,
      }));
      service = new ZaloBulkService(
        db as PrismaService,
        workbook,
        adapter as unknown as ZaloBulkAdapter,
        enabled,
        signals,
      );
      worker = new ZaloBulkWorker(
        db as PrismaService,
        adapter as unknown as ZaloBulkAdapter,
        service,
        signals,
      );
    });
    afterAll(async () => {
      if (!db) return;
      const campaigns = await db.zaloBulkCampaign.findMany({
        where: { userId: { in: owners } },
        select: { id: true },
      });
      const ids = campaigns.map((campaign) => campaign.id);
      await db.zaloBulkMessage.deleteMany({
        where: { recipient: { campaignId: { in: ids } } },
      });
      await db.zaloBulkAsset.deleteMany({ where: { userId: { in: owners } } });
      await db.zaloBulkEvent.deleteMany({ where: { campaignId: { in: ids } } });
      await db.zaloBulkRecipient.deleteMany({
        where: { campaignId: { in: ids } },
      });
      await db.zaloBulkLane.deleteMany({
        where: { campaignId: { in: ids } },
      });
      await db.zaloBulkCampaign.deleteMany({ where: { id: { in: ids } } });
      await db.zaloPersonalConnection.deleteMany({
        where: { userId: { in: owners } },
      });
      await db.user.deleteMany({ where: { id: { in: owners } } });
      await db.$disconnect();
    });

    async function imported(
      rows = [['0901234567', 'first', 'second', 'third']],
      order = [1, 2, 3],
      requestId = randomUUID(),
    ) {
      const book = new Workbook();
      const sheet = book.addWorksheet('Customers');
      sheet.addRow(['SĐT', 'Tin nhắn 1', 'Tin nhắn 2', 'Tin nhắn 3']);
      rows.forEach((row) => sheet.addRow(row));
      const buffer = Buffer.from(await book.xlsx.writeBuffer());
      const dto: ImportZaloBulkDto = {
        accountId,
        requestId,
        name: 'Test campaign',
        intervalMs: 10_000,
        messageOrder: order,
      };
      return {
        dto,
        file: { buffer, size: buffer.length, originalname: 'customers.xlsx' },
      };
    }
    async function create(rows?: string[][], order?: number[]) {
      const { dto, file } = await imported(rows, order);
      return (await service.import(owner, dto, file)).campaign.id;
    }
    const lanesOf = (campaignId: string) =>
      db.zaloBulkLane.findMany({
        where: { campaignId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
    const laneOf = (campaignId: string) =>
      db.zaloBulkLane.findFirstOrThrow({
        where: { campaignId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
    const processLane = (laneId: string, instance = worker) =>
      (instance as unknown as { process(id: string): Promise<void> }).process(
        laneId,
      );
    async function run(id: string, instance = worker) {
      for (const lane of await lanesOf(id)) {
        await db.zaloBulkLane.update({
          where: { id: lane.id },
          data: { nextActionAt: new Date(0), nextLookupAt: new Date(0) },
        });
        await processLane(lane.id, instance);
      }
    }

    it('imports as DRAFT, converges concurrent requests, and rejects requestId payload reuse', async () => {
      const { dto, file } = await imported();
      const [first, second] = await Promise.all([
        service.import(owner, dto, file),
        service.import(owner, dto, file),
      ]);
      expect(first.campaign.id).toBe(second.campaign.id);
      expect(first.campaign.status).toBe('DRAFT');
      expect(
        await db.zaloBulkCampaign.count({ where: { userId: owner } }),
      ).toBe(1);
      const independent = await service.import(
        owner,
        { ...dto, requestId: randomUUID() },
        file,
      );
      expect(independent.deduplicated).toBe(false);
      expect(independent.campaign.id).not.toBe(first.campaign.id);
      expect(
        await db.zaloBulkCampaign.count({ where: { userId: owner } }),
      ).toBe(2);
      await expect(
        service.import(owner, { ...dto, intervalMs: 20_000 }, file),
      ).rejects.toMatchObject({ status: 409 });
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('sends exact messages in configured order, records confirmations and completes', async () => {
      const id = await create(undefined, [3, 1, 2]);
      await service.start(owner, id);
      for (let step = 0; step < 5; step++) await run(id);
      expect(adapter.send.mock.calls.map((call) => call.slice(0, 4))).toEqual([
        [owner, accountId, '84901234567', 'third'],
        [owner, accountId, '84901234567', 'first'],
        [owner, accountId, '84901234567', 'second'],
      ]);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 1 },
        messageCounts: { SENT: 3 },
      });
      await service.start(owner, id);
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(3);
    });

    it('a real unique index lets one campaign run on a nick while the other waits in its queue', async () => {
      const a = await create([['0901234567', 'a']]);
      const b = await create([['0901234568', 'b']]);
      const starts = await Promise.allSettled([
        service.start(owner, a),
        service.start(owner, b),
      ]);
      expect(starts.every((result) => result.status === 'fulfilled')).toBe(
        true,
      );
      expect(
        await db.zaloBulkLane.count({
          where: { activeAccountId: accountId },
        }),
      ).toBe(1);
      const states = (await Promise.all([a, b].map((id) => lanesOf(id)))).map(
        (lanes) => lanes[0].status,
      );
      expect(states.sort()).toEqual(['RUNNING', 'SCHEDULED']);
    });

    it('only one worker dispatches when separate workers race for the same lease', async () => {
      const id = await create([['0901234567', 'hello']]);
      await service.start(owner, id);
      await run(id);
      const other = new ZaloBulkWorker(
        db as PrismaService,
        adapter as unknown as ZaloBulkAdapter,
        service,
        signals,
      );
      const lane = await laneOf(id);
      await db.zaloBulkLane.update({
        where: { id: lane.id },
        data: { nextActionAt: new Date(0) },
      });
      await Promise.all([
        processLane(lane.id, worker),
        processLane(lane.id, other),
      ]);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      expect(await service.summary(owner, id)).toMatchObject({
        counts: { SUCCESS: 1 },
      });
    });

    it('pause allows only the committed in-flight send; resume does not repeat confirmed steps', async () => {
      const id = await create();
      await service.start(owner, id);
      await run(id);
      let finish!: (value: { messageId: string; warning: null }) => void;
      let began!: () => void;
      const started = new Promise<void>((resolve) => {
        began = resolve;
      });
      adapter.send.mockImplementationOnce(() => {
        began();
        return new Promise((resolve) => {
          finish = resolve;
        });
      });
      const active = run(id);
      await started;
      expect(await service.pause(owner, id)).toMatchObject({
        status: 'PAUSED',
        inFlight: true,
      });
      await expect(service.start(owner, id)).rejects.toMatchObject({
        status: 409,
      });
      finish({ messageId: 'first-confirmed', warning: null });
      await active;
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      await service.start(owner, id);
      await run(id);
      await run(id);
      await run(id);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'first',
        'second',
        'third',
      ]);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
      });
    });

    it('recovers a crashed SENDING checkpoint as unknown and never resends it', async () => {
      const id = await create();
      await service.start(owner, id);
      await run(id);
      const row = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: id },
        include: { messages: { orderBy: { position: 'asc' } } },
      });
      await db.zaloBulkMessage.update({
        where: { id: row.messages[0].id },
        data: { status: 'SENDING', attemptedAt: new Date() },
      });
      await db.zaloBulkLane.updateMany({
        where: { campaignId: id },
        data: { leaseToken: randomUUID(), leaseUntil: new Date(0) },
      });
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
        counts: { UNKNOWN_ERROR: 1 },
      });
      await run(id);
      expect(adapter.send).not.toHaveBeenCalled();
      expect(
        (
          await service.recipients(owner, id, { page: 1, limit: 10 })
        ).items[0].messages.map((m) => m.status),
      ).toEqual(['UNKNOWN', 'SKIPPED', 'SKIPPED']);
    });

    it('records the actual four customer outcomes without guessing', async () => {
      const id = await create([
        ['0901234567', 'ok'],
        ['0901234568', 'missing'],
        ['0901234569', 'blocked'],
        ['0901234570', 'unknown'],
      ]);
      adapter.lookup.mockImplementation(async (_session, phone) =>
        phone.endsWith('568') ? null : { userId: phone.replace(/\D/g, '') },
      );
      adapter.send.mockImplementation(async (_owner, _account, _uid, text) => {
        if (text === 'blocked')
          throw new BulkProviderError(
            'RECIPIENT_CANNOT_MESSAGE',
            'CANNOT_MESSAGE',
            false,
            '123',
          );
        if (text === 'unknown')
          throw new BulkProviderError(
            'PROVIDER_UNKNOWN_ERROR',
            'UNKNOWN_ERROR',
            false,
            '112',
          );
        return { messageId: 'actual-confirmation', warning: null };
      });
      await service.start(owner, id);
      for (let step = 0; step < 7; step++) await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: {
          SUCCESS: 1,
          NOT_FOUND: 1,
          CANNOT_MESSAGE: 1,
          UNKNOWN_ERROR: 1,
        },
      });
      expect(adapter.send).toHaveBeenCalledTimes(3);
    });

    it('halts on Zalo protection and does not retry an uncertain send', async () => {
      const id = await create();
      adapter.send.mockRejectedValue(
        new BulkProviderError(
          'PROVIDER_PROTECTION',
          'UNKNOWN_ERROR',
          true,
          '429',
        ),
      );
      await service.start(owner, id);
      await run(id);
      await run(id);
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'PROVIDER_PROTECTION',
        counts: { UNKNOWN_ERROR: 1 },
      });
      expect(adapter.send).toHaveBeenCalledTimes(1);
    });

    it('will not message the same resolved Zalo UID twice through two phones in one campaign', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      adapter.lookup.mockResolvedValue({ userId: '123456789' });
      await service.start(owner, id);
      for (let i = 0; i < 4; i++) await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 1, SKIPPED: 1 },
      });
    });

    it('offline/revoked accounts pause before dispatch; revoking admin also stops the worker', async () => {
      const id = await create();
      await service.start(owner, id);
      adapter.ready.mockRejectedValueOnce(
        new BulkProviderError(
          'ACCOUNT_OFFLINE',
          'UNKNOWN_ERROR',
          true,
          null,
          true,
        ),
      );
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        pauseReason: 'ACCOUNT_OFFLINE',
        counts: { PENDING: 1 },
      });
      await service.start(owner, id);
      await db.user.update({ where: { id: owner }, data: { role: 'member' } });
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        pauseReason: 'OWNER_NO_LONGER_ADMIN',
      });
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('exports real per-step evidence and treats formula-looking message text as text', async () => {
      const id = await create([
        ['0901234567', '=HYPERLINK("https://example.org")'],
      ]);
      const exportBook = new Workbook();
      await exportBook.xlsx.load((await service.export(owner, id)) as never);
      const sheet = exportBook.worksheets[0];
      expect(sheet.getCell('B2').value).toBe('+84901234567');
      expect(sheet.getCell('J2').value).toBe(
        '=HYPERLINK("https://example.org")',
      );
      expect(sheet.getCell('E2').value).toBe('Chờ xử lý');
      await expect(service.export(randomUUID(), id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        service.recipients(randomUUID(), id, { page: 1, limit: 10 }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('replays durable SSE events from a cursor and isolates ownership', async () => {
      const id = await create();
      const events = await service.stream(owner, id, '0');
      const replay = await firstValueFrom(events.pipe(skip(1)));
      expect(replay.type).toBe('IMPORTED');
      expect(typeof replay.id).toBe('string');
      await expect(service.stream(randomUUID(), id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(service.stream(owner, id, '-1')).rejects.toMatchObject({
        status: 400,
      });
    });

    it('cancel releases the selected account without deleting audit evidence', async () => {
      const id = await create();
      await service.start(owner, id);
      await service.pause(owner, id);
      expect(await service.cancel(owner, id)).toMatchObject({
        status: 'CANCELLED',
        counts: { CANCELLED: 1 },
      });
      await expect(service.start(owner, id)).rejects.toMatchObject({
        status: 409,
      });
      const other = await create([['0901234568', 'another']]);
      await expect(service.start(owner, other)).resolves.toMatchObject({
        status: 'RUNNING',
      });
      const cancelled = await db.zaloBulkEvent.findFirst({
        where: { campaignId: id, kind: 'CANCELLED' },
      });
      expect(cancelled?.data).toMatchObject({
        recipients: { CANCELLED: 1 },
        messages: { SKIPPED: 3 },
      });
      expect(
        await db.zaloBulkEvent.count({ where: { campaignId: id } }),
      ).toBeGreaterThan(1);
    });

    it('retries a failed acknowledgement transaction without resubmitting to Zalo', async () => {
      const id = await create([['0901234567', 'hello']]);
      await service.start(owner, id);
      await run(id);
      adapter.send.mockImplementationOnce(async () => {
        jest
          .spyOn(db, '$transaction')
          .mockRejectedValueOnce(
            new Error('Transient acknowledgement failure'),
          );
        return { messageId: 'confirmed-before-db-error', warning: null };
      });
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      expect(await service.summary(owner, id)).toMatchObject({
        counts: { SUCCESS: 1 },
        messageCounts: { SENT: 1 },
      });
      const row = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id } },
      });
      expect(row.providerMessageId).toBe('confirmed-before-db-error');
      jest.restoreAllMocks();
    });

    it('fences a late response from an expired worker and never sends remaining steps', async () => {
      const id = await create();
      await service.start(owner, id);
      await run(id);
      let finish!: (result: { messageId: string; warning: null }) => void;
      let began!: () => void;
      const started = new Promise<void>((resolve) => {
        began = resolve;
      });
      adapter.send.mockImplementationOnce(() => {
        began();
        return new Promise((resolve) => {
          finish = resolve;
        });
      });
      const oldWorker = run(id);
      await started;
      await db.zaloBulkLane.updateMany({
        where: { campaignId: id },
        data: {
          leaseUntil: new Date(0),
          nextActionAt: new Date(0),
          nextLookupAt: new Date(0),
        },
      });
      const replacement = new ZaloBulkWorker(
        db as PrismaService,
        adapter as unknown as ZaloBulkAdapter,
        service,
        signals,
      );
      await run(id, replacement);
      finish({ messageId: 'late-confirmation', warning: null });
      await oldWorker;
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: { UNKNOWN_ERROR: 1 },
        messageCounts: { UNKNOWN: 1, SKIPPED: 2 },
      });
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
    });

    it('retains a known pre-dispatch local-quota failure for explicit resume', async () => {
      const id = await create([['0901234567', 'hello']]);
      await service.start(owner, id);
      await run(id);
      adapter.send.mockRejectedValueOnce(
        new BulkProviderError(
          'LOCAL_RATE_LIMIT',
          'UNKNOWN_ERROR',
          true,
          null,
          true,
        ),
      );
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'PAUSED',
        counts: { PROCESSING: 1 },
        messageCounts: { PENDING: 1 },
      });
      await service.start(owner, id);
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        counts: { SUCCESS: 1 },
        messageCounts: { SENT: 1 },
      });
    });

    const rateLimited = () =>
      new BulkProviderError(
        'PROVIDER_RATE_LIMITED',
        'UNKNOWN_ERROR',
        true,
        '429',
        true,
        true,
      );
    const due = (id: string, data: object) =>
      db.zaloBulkLane.updateMany({ where: { campaignId: id }, data });
    const tickOnce = async (id: string) => processLane((await laneOf(id)).id);
    const past = new Date(0);

    it('resolves the next customer while the send interval is still running, without sending early', async () => {
      const id = await create([
        ['0901234567', 'a1', 'a2'],
        ['0901234568', 'b1', 'b2'],
      ]);
      await service.start(owner, id);
      await run(id);
      await run(id);
      expect(adapter.lookup).toHaveBeenCalledTimes(1);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      const waiting = await laneOf(id);
      expect(waiting.nextActionAt.getTime()).toBeGreaterThan(
        Date.now() + 1_000,
      );
      expect(waiting.nextActionAt.getTime()).toBeLessThan(Date.now() + 4_000);
      await tickOnce(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      await due(id, { nextLookupAt: past });
      await tickOnce(id);
      expect(adapter.lookup).toHaveBeenCalledTimes(2);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      const second = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: id, rowNumber: 3 },
      });
      expect(second.targetUserId).toBe('84901234568');
      await due(id, { nextLookupAt: past });
      await tickOnce(id);
      expect(adapter.lookup).toHaveBeenCalledTimes(2);
      await due(id, { nextActionAt: past });
      await tickOnce(id);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'a1',
        'a2',
      ]);
    });

    it('backs off on a Zalo 429 without losing the message, then sends it exactly once', async () => {
      const id = await create([['0901234567', 'hello']]);
      adapter.send.mockRejectedValueOnce(rateLimited()).mockResolvedValueOnce({
        messageId: 'confirmed-after-429',
        warning: null,
      });
      await service.start(owner, id);
      await run(id);
      await run(id);
      const throttled = await service.summary(owner, id);
      expect(throttled).toMatchObject({
        status: 'RUNNING',
        backoffLevel: 1,
        lastErrorCode: 'PROVIDER_RATE_LIMITED',
        messageCounts: { PENDING: 1 },
        counts: { PROCESSING: 1 },
      });
      expect(throttled.nextActionAt.getTime()).toBeGreaterThan(
        Date.now() + 20_000,
      );
      await tickOnce(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(2);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        backoffLevel: 0,
        lastErrorCode: null,
        counts: { SUCCESS: 1 },
        messageCounts: { SENT: 1 },
      });
      const sent = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id } },
      });
      expect(sent.providerMessageId).toBe('confirmed-after-429');
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: id, kind: 'BACKOFF' },
        }),
      ).toBe(1);
    });

    it('backs off a throttled lookup and resumes the same customer', async () => {
      const id = await create([['0901234567', 'hello']]);
      adapter.lookup.mockRejectedValueOnce(
        new BulkProviderError(
          'LOCAL_LOOKUP_RATE_LIMIT',
          'UNKNOWN_ERROR',
          true,
          null,
          true,
          true,
        ),
      );
      await service.start(owner, id);
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'RUNNING',
        backoffLevel: 1,
        counts: { PROCESSING: 1 },
      });
      await run(id);
      await run(id);
      expect(adapter.lookup).toHaveBeenCalledTimes(2);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 1 },
      });
    });

    it('pauses with the real reason once backoff is exhausted and resumes without a duplicate', async () => {
      const id = await create([['0901234567', 'hello']]);
      adapter.send.mockRejectedValue(rateLimited());
      await service.start(owner, id);
      await run(id);
      for (let attempt = 0; attempt < 7; attempt++) await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(7);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'PROVIDER_RATE_LIMITED',
        counts: { PROCESSING: 1 },
        messageCounts: { PENDING: 1 },
      });
      adapter.send.mockResolvedValue({ messageId: 'recovered', warning: null });
      await service.start(owner, id);
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(8);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        messageCounts: { SENT: 1 },
      });
    });

    it('cancelling mid-flight keeps the confirmed message and never sends the rest', async () => {
      const id = await create();
      await service.start(owner, id);
      await run(id);
      let finish!: (value: { messageId: string; warning: null }) => void;
      let began!: () => void;
      const started = new Promise<void>((resolve) => {
        began = resolve;
      });
      adapter.send.mockImplementationOnce(() => {
        began();
        return new Promise((resolve) => {
          finish = resolve;
        });
      });
      const active = run(id);
      await started;
      expect(await service.cancel(owner, id)).toMatchObject({
        status: 'CANCELLING',
        inFlight: true,
      });
      finish({ messageId: 'confirmed-before-cancel', warning: null });
      await active;
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'CANCELLED',
        inFlight: false,
        counts: { CANCELLED: 1 },
        messageCounts: { SENT: 1, SKIPPED: 2 },
      });
      await run(id);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      await expect(service.start(owner, id)).rejects.toMatchObject({
        status: 409,
      });
    });

    it('runs a Test.xlsx-shaped campaign end to end: sequential order, each message confirmed once', async () => {
      const book = new Workbook();
      const sheet = book.addWorksheet('Khách hàng');
      sheet.addRow([
        'SĐT',
        'Tin nhắn 1',
        'Tin nhắn 2',
        'Tin nhắn 3',
        'Tin nhắn 4',
        'Tin nhắn 5',
        'Tin nhắn 6',
      ]);
      sheet.addRow(['0901000001', 'hi', 'chào em']);
      sheet.addRow(['0901000002', 'hi ', 'alo em']);
      sheet.addRow(['0901000003', 'alo', 'cafe không em']);
      sheet.addRow(['0901000004', 'alo anh', 'gêm không anh']);
      const buffer = Buffer.from(await book.xlsx.writeBuffer());
      const result = await service.import(
        owner,
        {
          accountId,
          requestId: randomUUID(),
          name: 'Test.xlsx',
          intervalMs: 10_000,
        },
        { buffer, size: buffer.length, originalname: 'Test.xlsx' },
      );
      const id = result.campaign.id;
      expect(result.campaign).toMatchObject({
        status: 'DRAFT',
        total: 4,
        messageOrder: [1, 2, 3, 4, 5, 6],
      });
      await service.start(owner, id);
      for (let step = 0; step < 12; step++) await run(id);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'hi',
        'chào em',
        'hi ',
        'alo em',
        'alo',
        'cafe không em',
        'alo anh',
        'gêm không anh',
      ]);
      expect(adapter.send.mock.calls.map((call) => call[2])).toEqual([
        '84901000001',
        '84901000001',
        '84901000002',
        '84901000002',
        '84901000003',
        '84901000003',
        '84901000004',
        '84901000004',
      ]);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 4 },
        messageCounts: { SENT: 8 },
        progress: { percent: 100, sentMessages: 8, totalMessages: 8 },
      });
      const confirmations = await db.zaloBulkMessage.findMany({
        where: { recipient: { campaignId: id } },
        select: { providerMessageId: true },
      });
      expect(
        new Set(confirmations.map((message) => message.providerMessageId)).size,
      ).toBe(8);
    });

    const recipientRows = (id: string) =>
      db.zaloBulkRecipient.findMany({
        where: { campaignId: id },
        orderBy: { rowNumber: 'asc' },
      });
    const lookupBy = (outcomes: Record<string, unknown>) =>
      adapter.lookup.mockImplementation(async (_session, phone: string) => {
        const outcome = outcomes[phone.slice(-3)];
        if (outcome instanceof Error) throw outcome;
        if (outcome === null) return null;
        return { userId: phone.replace(/\D/g, ''), displayName: 'Khách' };
      });

    it('skips a search-restricted number immediately, records Zalo detail and moves on to the next customer', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
        ['0901234569', 'three'],
      ]);
      lookupBy({
        '568': new ZaloApiError('Người dùng không cho phép tìm kiếm', 212),
      });
      await service.start(owner, id);
      for (let step = 0; step < 8; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual([
        'SUCCESS',
        'SEARCH_RESTRICTED',
        'SUCCESS',
      ]);
      expect(rows[1]).toMatchObject({
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'Người dùng không cho phép tìm kiếm',
        targetUserId: null,
      });
      expect(
        adapter.lookup.mock.calls.filter((call) => call[1].endsWith('568')),
      ).toHaveLength(1);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'one',
        'three',
      ]);
      const summary = await service.summary(owner, id);
      expect(summary).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 2, SEARCH_RESTRICTED: 1 },
        backoffLevel: 0,
        progress: { percent: 100 },
      });
      const skipped = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id, rowNumber: 3 } },
      });
      expect(skipped.status).toBe('SKIPPED');
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: id, kind: { in: ['BACKOFF', 'PAUSED'] } },
        }),
      ).toBe(0);
      const results = await db.zaloBulkEvent.findMany({
        where: { campaignId: id, kind: 'RECIPIENT_RESULT' },
        orderBy: { id: 'asc' },
      });
      const event = results.find(
        (item) =>
          (item.data as { status?: string }).status === 'SEARCH_RESTRICTED',
      )!;
      expect(event.data).toMatchObject({
        rowNumber: 3,
        status: 'SEARCH_RESTRICTED',
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'Người dùng không cho phép tìm kiếm',
      });
    });

    it('classifies every customer outcome of a mixed Test.xlsx-shaped campaign without stalling', async () => {
      const id = await create([
        ['0901000001', 'a'],
        ['0901000002', 'b'],
        ['0901000003', 'c'],
        ['0901000004', 'd'],
        ['0901000005', 'e'],
        ['0901000006', 'f'],
      ]);
      lookupBy({
        '002': new ZaloApiError('restricted', 212),
        '003': null,
        '005': new ZaloApiError('boom', 999),
      });
      adapter.send.mockImplementation(async (_o, _a, _uid, text: string) => {
        if (text === 'd')
          throw new ZaloApiError('Không nhận tin nhắn từ người lạ', 123);
        return { messageId: `ok-${text}`, warning: null };
      });
      await service.start(owner, id);
      for (let step = 0; step < 24; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => [row.rowNumber, row.status])).toEqual([
        [2, 'SUCCESS'],
        [3, 'SEARCH_RESTRICTED'],
        [4, 'NOT_FOUND'],
        [5, 'CANNOT_MESSAGE'],
        [6, 'UNVERIFIED'],
        [7, 'SUCCESS'],
      ]);
      expect(rows[3]).toMatchObject({
        errorCode: 'RECIPIENT_CANNOT_MESSAGE',
        providerCode: '123',
        errorDetail: 'Không nhận tin nhắn từ người lạ',
      });
      expect(rows[4]).toMatchObject({
        errorCode: 'PROVIDER_UNKNOWN_ERROR',
        providerCode: '999',
        errorDetail: 'boom',
        lookupAttempts: 3,
      });
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'a',
        'd',
        'f',
      ]);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        counts: {
          SUCCESS: 2,
          SEARCH_RESTRICTED: 1,
          NOT_FOUND: 1,
          CANNOT_MESSAGE: 1,
          UNVERIFIED: 1,
        },
        messageCounts: { SENT: 2, REJECTED: 1, SKIPPED: 3 },
      });
      const rejected = await db.zaloBulkMessage.findFirstOrThrow({
        where: { status: 'REJECTED', recipient: { campaignId: id } },
      });
      expect(rejected).toMatchObject({
        errorCode: 'RECIPIENT_CANNOT_MESSAGE',
        errorDetail: 'Không nhận tin nhắn từ người lạ',
      });
    });

    it('retries a transient lookup connection error a bounded number of times, then moves on', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      lookupBy({ '567': new Error('fetch failed') });
      await service.start(owner, id);
      for (let step = 0; step < 10; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual([
        'CONNECTION_ERROR',
        'SUCCESS',
      ]);
      expect(rows[0]).toMatchObject({
        errorCode: 'LOOKUP_CONNECTION_ERROR',
        lookupAttempts: 3,
      });
      expect(
        adapter.lookup.mock.calls.filter((call) => call[1].endsWith('567')),
      ).toHaveLength(3);
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: id, kind: 'LOOKUP_RETRY' },
        }),
      ).toBe(2);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual(['two']);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        backoffLevel: 0,
      });
    });

    it('recovers when a connection error clears on the second attempt, with a single send', async () => {
      const id = await create([['0901234567', 'one']]);
      adapter.lookup
        .mockRejectedValueOnce(new Error('socket hang up'))
        .mockResolvedValueOnce({ userId: '84901234567', displayName: 'Khách' });
      await service.start(owner, id);
      for (let step = 0; step < 4; step++) await run(id);
      expect(adapter.lookup).toHaveBeenCalledTimes(2);
      expect(adapter.send).toHaveBeenCalledTimes(1);
      const [row] = await recipientRows(id);
      expect(row).toMatchObject({
        status: 'SUCCESS',
        errorCode: null,
        errorDetail: null,
      });
    });

    it('schedules the next lookup attempt after a short delay without backing off the whole campaign', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      lookupBy({ '567': new Error('fetch failed') });
      await service.start(owner, id);
      await run(id);
      const waiting = await laneOf(id);
      expect(waiting.nextLookupAt.getTime()).toBeGreaterThan(
        Date.now() + 4_000,
      );
      expect(waiting.nextLookupAt.getTime()).toBeLessThan(Date.now() + 9_000);
      expect(waiting.status).toBe('RUNNING');
      expect(waiting.backoffLevel).toBe(0);
    });

    it('lookup failures never pause the campaign or leave the lease held', async () => {
      const id = await create([['0901234567', 'one']]);
      adapter.lookup.mockRejectedValue(new ZaloApiError('weird', 555));
      await service.start(owner, id);
      for (let step = 0; step < 4; step++) await run(id);
      const campaign = await laneOf(id);
      expect(campaign).toMatchObject({
        status: 'COMPLETED',
        leaseToken: null,
        activeAccountId: null,
      });
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('streams the failure reason in real time through the durable event feed', async () => {
      const id = await create([['0901234567', 'one']]);
      lookupBy({ '567': new ZaloApiError('restricted', 212) });
      await service.start(owner, id);
      await run(id);
      await run(id);
      const events = await service.stream(owner, id, '0');
      const first = await firstValueFrom(
        events.pipe(
          filter((event) => event.type === 'RECIPIENT_RESULT'),
          take(1),
        ),
      );
      expect(first.data).toMatchObject({
        status: 'SEARCH_RESTRICTED',
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'restricted',
      });
    });

    const finishedCampaign = async (rows: string[][]) => {
      const id = await create(rows);
      await service.start(owner, id);
      for (let step = 0; step < rows.length * 4 + 4; step++) await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
      });
      return id;
    };

    it('reuses cached lookup verdicts across campaigns of the same account without calling Zalo', async () => {
      lookupBy({
        '568': new ZaloApiError('restricted', 212),
        '569': null,
      });
      const rows = [
        ['0901234567', 'one'],
        ['0901234568', 'two'],
        ['0901234569', 'three'],
      ];
      await finishedCampaign(rows);
      expect(adapter.lookup).toHaveBeenCalledTimes(3);
      adapter.lookup.mockClear();
      adapter.send.mockClear();
      const id = await finishedCampaign(rows);
      expect(adapter.lookup).not.toHaveBeenCalled();
      const results = await recipientRows(id);
      expect(results.map((row) => row.status)).toEqual([
        'SUCCESS',
        'SEARCH_RESTRICTED',
        'NOT_FOUND',
      ]);
      expect(results[1]).toMatchObject({
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'restricted',
      });
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual(['one']);
      const resolved = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: id, kind: 'RECIPIENT_RESOLVED' },
      });
      expect(resolved.data).toMatchObject({ cached: true });
    });

    it('does not reuse a stale verdict or the verdict of another account', async () => {
      const rows = [['0901234567', 'one']];
      await finishedCampaign(rows);
      adapter.lookup.mockClear();
      await db.$executeRawUnsafe(
        'UPDATE zalo_bulk_lookup_cache SET resolved_at = NOW(3) - INTERVAL 8 DAY WHERE account_id = ?',
        accountId,
      );
      await finishedCampaign(rows);
      expect(adapter.lookup).toHaveBeenCalledTimes(1);
      const refreshed = await db.zaloBulkLookupCache.findUniqueOrThrow({
        where: { accountId_phone: { accountId, phone: '+84901234567' } },
      });
      expect(Date.now() - refreshed.resolvedAt.getTime()).toBeLessThan(60_000);
      adapter.lookup.mockClear();
      const foreign = randomUUID();
      await db.zaloBulkLookupCache.create({
        data: {
          accountId: foreign,
          phone: '+84901234999',
          outcome: 'RESOLVED',
          targetUserId: '84900000001',
        },
      });
      await finishedCampaign([['0901234999', 'two']]);
      expect(adapter.lookup).toHaveBeenCalledTimes(1);
      await db.zaloBulkLookupCache.deleteMany({
        where: { accountId: foreign },
      });
    });

    it('a cached uid that collides inside one campaign finishes only that customer', async () => {
      const first = await finishedCampaign([['0901234567', 'one']]);
      expect(first).toBeTruthy();
      await db.zaloBulkLookupCache.update({
        where: {
          accountId_phone: { accountId, phone: '+84901234567' },
        },
        data: { targetUserId: '84901234568' },
      });
      await db.zaloBulkLookupCache.create({
        data: {
          accountId,
          phone: '+84901234568',
          outcome: 'RESOLVED',
          targetUserId: '84901234568',
        },
      });
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      adapter.send.mockClear();
      await service.start(owner, id);
      for (let step = 0; step < 10; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual(['SUCCESS', 'SKIPPED']);
      expect(rows[1].errorCode).toBe('DUPLICATE_ZALO_USER');
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
      });
      expect(adapter.send).toHaveBeenCalledTimes(1);
    });

    it('spaces messages to the same customer closely and the next customer by the full interval', async () => {
      const id = await create([
        ['0901234567', 'a1', 'a2'],
        ['0901234568', 'b1'],
      ]);
      await service.start(owner, id);
      await run(id);
      await run(id);
      const afterFirst = await laneOf(id);
      const firstSent = await db.zaloBulkMessage.findFirstOrThrow({
        where: {
          recipient: { campaignId: id },
          position: 0,
          attemptedAt: { not: null },
        },
      });
      expect(
        afterFirst.nextActionAt.getTime() - firstSent.attemptedAt!.getTime(),
      ).toBeGreaterThanOrEqual(2_500);
      expect(
        afterFirst.nextActionAt.getTime() - firstSent.attemptedAt!.getTime(),
      ).toBeLessThan(3_500);
      await due(id, { nextActionAt: past, nextLookupAt: past });
      await tickOnce(id);
      const afterLast = await laneOf(id);
      const secondSent = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id, rowNumber: 2 }, position: 1 },
      });
      expect(
        afterLast.nextActionAt.getTime() - secondSent.attemptedAt!.getTime(),
      ).toBeGreaterThanOrEqual(10_000);
    });

    it('never dispatches more than the safe number of messages per minute for one account', async () => {
      const id = await create([['0901234567', 'one']]);
      const history = await create([['0901234500', 'x']]);
      const holder = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: history },
      });
      for (let index = 0; index < 8; index++)
        await db.zaloBulkMessage.create({
          data: {
            id: randomUUID(),
            recipientId: holder.id,
            position: 10 + index,
            sourceColumn: 1,
            content: 'x',
            status: 'SENT',
            attemptedAt: new Date(Date.now() - index * 1_000),
          },
        });
      adapter.send.mockClear();
      await service.start(owner, id);
      await run(id);
      await run(id);
      expect(adapter.send).not.toHaveBeenCalled();
      const waiting = await laneOf(id);
      expect(waiting.status).toBe('RUNNING');
      expect(waiting.nextActionAt.getTime()).toBeGreaterThan(
        Date.now() + 40_000,
      );
      expect(waiting.nextActionAt.getTime()).toBeLessThan(Date.now() + 62_000);
    });

    it('pushes progress events to the stream immediately instead of waiting for the poll', async () => {
      const id = await create([['0901234567', 'one']]);
      await service.start(owner, id);
      const events = await service.stream(owner, id);
      const received: { type: string; at: number }[] = [];
      const subscription = events.subscribe((event) =>
        received.push({ type: event.type!, at: Date.now() }),
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      await run(id);
      const lookupDoneAt = Date.now();
      await run(id);
      const sendDoneAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 400));
      subscription.unsubscribe();
      const sent = received.find((event) => event.type === 'MESSAGE_SENT');
      expect(sent).toBeDefined();
      expect(sent!.at).toBeGreaterThanOrEqual(lookupDoneAt);
      expect(sent!.at - sendDoneAt).toBeLessThan(400);
      expect(
        received.filter((event) => event.type === 'snapshot').length,
      ).toBeGreaterThan(1);
    });

    it('wakes the worker immediately when a campaign is started, without waiting for the poll', async () => {
      const scheduled = new ZaloBulkWorker(
        db as PrismaService,
        adapter as unknown as ZaloBulkAdapter,
        service,
        signals,
      );
      scheduled.onModuleInit();
      const id = await create([['0907771234', 'one']]);
      adapter.lookup.mockClear();
      const began = Date.now();
      await service.start(owner, id);
      let resolved = 0;
      while (!resolved && Date.now() - began < 3_000) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        resolved = adapter.lookup.mock.calls.filter((call) =>
          call[1].endsWith('907771234'),
        ).length;
      }
      await scheduled.onModuleDestroy();
      expect(resolved).toBeGreaterThan(0);
      expect(Date.now() - began).toBeLessThan(1_500);
    });

    const uniquePhone = () =>
      `09071${String(Math.floor(Math.random() * 100000)).padStart(5, '0')}`;
    const uidOf = (phone: string) => `84${phone.slice(1)}`;
    const claimIdentity = (userId: string | null) =>
      db.zaloPersonalConnection.update({
        where: { id: accountId },
        data: { externalUserId: userId },
      });

    it("marks the sending account's own number SELF_SEND, skips it and keeps going", async () => {
      const own = uniquePhone();
      const other = uniquePhone();
      await claimIdentity(uidOf(own));
      const id = await create([
        [own, 'to me'],
        [other, 'to them'],
      ]);
      await service.start(owner, id);
      for (let step = 0; step < 8; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual(['SELF_SEND', 'SUCCESS']);
      expect(rows[0]).toMatchObject({
        errorCode: 'SELF_SEND',
        targetUserId: null,
        errorDetail: expect.stringContaining('trùng'),
      });
      expect(adapter.send.mock.calls.map((call) => call[2])).toEqual([
        uidOf(other),
      ]);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
        counts: { SELF_SEND: 1, SUCCESS: 1 },
      });
      const skipped = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id, rowNumber: 2 } },
      });
      expect(skipped.status).toBe('SKIPPED');
    });

    it('never concludes SELF_SEND without evidence of the account identity', async () => {
      const phone = uniquePhone();
      const id = await create([[phone, 'hello']]);
      await service.start(owner, id);
      for (let step = 0; step < 4; step++) await run(id);
      expect((await recipientRows(id))[0].status).toBe('SUCCESS');
      expect(adapter.send).toHaveBeenCalledTimes(1);
      await claimIdentity(uidOf(uniquePhone()));
      const again = await create([[uniquePhone(), 'hello']]);
      await service.start(owner, again);
      for (let step = 0; step < 4; step++) await run(again);
      expect((await recipientRows(again))[0].status).toBe('SUCCESS');
    });

    it('stops a legacy resolved customer that turns out to be the sending account before any send', async () => {
      const own = uniquePhone();
      await claimIdentity(uidOf(own));
      const id = await create([[own, 'to me']]);
      await db.zaloBulkRecipient.updateMany({
        where: { campaignId: id },
        data: { targetUserId: uidOf(own), status: 'PROCESSING' },
      });
      await service.start(owner, id);
      for (let step = 0; step < 3; step++) await run(id);
      expect((await recipientRows(id))[0]).toMatchObject({
        status: 'SELF_SEND',
        errorCode: 'SELF_SEND',
      });
      expect(adapter.send).not.toHaveBeenCalled();
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
      });
    });

    it('marks an unusable Zalo identity UNVERIFIED and continues', async () => {
      const bad = uniquePhone();
      const good = uniquePhone();
      adapter.lookup.mockImplementation(async (_session, phone: string) =>
        phone.endsWith(bad.slice(-5))
          ? { userId: 'abc', displayName: null }
          : { userId: phone.replace(/\D/g, ''), displayName: 'Khách' },
      );
      const id = await create([
        [bad, 'one'],
        [good, 'two'],
      ]);
      await service.start(owner, id);
      for (let step = 0; step < 6; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual(['UNVERIFIED', 'SUCCESS']);
      expect(rows[0]).toMatchObject({ errorCode: 'INVALID_PROVIDER_USER_ID' });
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
      });
    });

    it('an unexplained send failure for one customer never pauses the campaign', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      adapter.send
        .mockRejectedValueOnce(new ZaloApiError('boom', 777))
        .mockResolvedValue({ messageId: 'ok', warning: null });
      await service.start(owner, id);
      for (let step = 0; step < 8; step++) await run(id);
      const rows = await recipientRows(id);
      expect(rows.map((row) => row.status)).toEqual([
        'UNKNOWN_ERROR',
        'SUCCESS',
      ]);
      expect(rows[0]).toMatchObject({
        errorCode: 'PROVIDER_UNKNOWN_ERROR',
        providerCode: '777',
        errorDetail: 'boom',
      });
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
      });
      expect(adapter.send).toHaveBeenCalledTimes(2);
    });

    it('pauses only after repeated unexplained failures, and a success resets the streak', async () => {
      const rows = Array.from({ length: 12 }, (_, index) => [
        `09012345${String(10 + index)}`,
        `m${index}`,
      ]);
      adapter.send.mockImplementation(async (_o, _a, _u, text: string) => {
        if (text === 'm3') return { messageId: 'ok', warning: null };
        throw new ZaloApiError('boom', 777);
      });
      const id = await create(rows);
      await service.start(owner, id);
      for (let step = 0; step < 40; step++) {
        await db.$executeRawUnsafe(
          'UPDATE zalo_bulk_messages SET attempted_at = NOW(3) - INTERVAL 5 MINUTE WHERE attempted_at IS NOT NULL',
        );
        await run(id);
      }
      const summary = await service.summary(owner, id);
      expect(summary).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'REPEATED_PROVIDER_ERRORS',
        lastErrorCode: 'REPEATED_PROVIDER_ERRORS',
      });
      const statuses = (await recipientRows(id)).map((row) => row.status);
      expect(statuses.slice(0, 9)).toEqual([
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
        'SUCCESS',
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
        'UNKNOWN_ERROR',
      ]);
      expect(
        statuses
          .slice(9)
          .every((status) => ['PENDING', 'PROCESSING'].includes(status)),
      ).toBe(true);
      adapter.send.mockResolvedValue({ messageId: 'ok', warning: null });
      await service.start(owner, id);
      for (let step = 0; step < 20; step++) {
        await db.$executeRawUnsafe(
          'UPDATE zalo_bulk_messages SET attempted_at = NOW(3) - INTERVAL 5 MINUTE WHERE attempted_at IS NOT NULL',
        );
        await run(id);
      }
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        failureStreak: 0,
      });
    });

    it('still pauses for failures that affect the whole account', async () => {
      const id = await create([
        ['0901234567', 'one'],
        ['0901234568', 'two'],
      ]);
      adapter.lookup.mockRejectedValue(
        new BulkProviderError(
          'PROVIDER_AUTH_OR_RESTRICTION',
          'UNKNOWN_ERROR',
          true,
        ),
      );
      await service.start(owner, id);
      await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'PROVIDER_AUTH_OR_RESTRICTION',
        counts: { PROCESSING: 1, PENDING: 1 },
      });
    });

    it('resuming skips customers whose failure is already known and carries on with the rest', async () => {
      const id = await create([
        ['0901234567', 'a'],
        ['0901234568', 'b'],
        ['0901234569', 'c'],
        ['0901234570', 'd'],
        ['0901234571', 'e'],
      ]);
      const rows = await recipientRows(id);
      const mark = (rowNumber: number, data: object) =>
        db.zaloBulkRecipient.update({
          where: { id: rows.find((row) => row.rowNumber === rowNumber)!.id },
          data: { status: 'PROCESSING', ...data },
        });
      await mark(2, {
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'restricted',
      });
      await mark(3, {
        errorCode: 'LOOKUP_CONNECTION_ERROR',
        lookupAttempts: 3,
      });
      await mark(4, {
        errorCode: 'LOOKUP_CONNECTION_ERROR',
        lookupAttempts: 1,
      });
      const rejected = rows.find((row) => row.rowNumber === 5)!;
      await db.zaloBulkMessage.updateMany({
        where: { recipientId: rejected.id, position: 0 },
        data: {
          status: 'REJECTED',
          errorCode: 'RECIPIENT_CANNOT_MESSAGE',
          providerCode: '123',
        },
      });
      await db.zaloBulkCampaign.update({
        where: { id },
        data: { status: 'PAUSED', pauseReason: 'PROVIDER_UNKNOWN_ERROR' },
      });
      await db.zaloBulkLane.updateMany({
        where: { campaignId: id },
        data: { status: 'PAUSED', pauseReason: 'PROVIDER_UNKNOWN_ERROR' },
      });
      await service.start(owner, id);
      const settled = await recipientRows(id);
      expect(settled.map((row) => row.status)).toEqual([
        'SEARCH_RESTRICTED',
        'CONNECTION_ERROR',
        'PROCESSING',
        'CANNOT_MESSAGE',
        'PENDING',
      ]);
      expect(settled[0]).toMatchObject({
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        errorDetail: 'restricted',
      });
      expect(
        await db.zaloBulkEvent.count({
          where: { campaignId: id, kind: 'RECIPIENT_RESULT' },
        }),
      ).toBe(3);
      for (let step = 0; step < 14; step++) await run(id);
      expect(await service.summary(owner, id)).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
        counts: {
          SEARCH_RESTRICTED: 1,
          CONNECTION_ERROR: 1,
          CANNOT_MESSAGE: 1,
          SUCCESS: 2,
        },
      });
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'c',
        'e',
      ]);
    });

    const nicks = async (count: number) => {
      const created: string[] = [];
      for (let index = 0; index < count; index++) {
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
        created.push(id);
      }
      return created;
    };
    const importMany = async (
      accountIds: string[],
      rows: string[][],
      requestId = randomUUID(),
    ) => {
      const { dto, file } = await imported(rows, [1, 2, 3], requestId);
      return service.import(
        owner,
        { ...dto, accountId: undefined, accountIds },
        file,
      );
    };
    const phones = (count: number, prefix = '09088') =>
      Array.from(
        { length: count },
        (_, index) => `${prefix}${String(10000 + index)}`,
      );
    const bookOf = (count: number, columns = 3) =>
      phones(count).map((phone, index) => [
        phone,
        ...Array.from(
          { length: columns },
          (_, column) => `c${index}-m${column + 1}`,
        ),
      ]);
    const drive = async (id: string, rounds: number) => {
      for (let round = 0; round < rounds; round++) {
        await db.$executeRawUnsafe(
          'UPDATE zalo_bulk_messages SET attempted_at = NOW(3) - INTERVAL 5 MINUTE WHERE attempted_at IS NOT NULL',
        );
        await db.zaloBulkLane.updateMany({
          where: { campaignId: id, status: 'RUNNING' },
          data: { nextActionAt: new Date(0), nextLookupAt: new Date(0) },
        });
        await Promise.all(
          (await lanesOf(id))
            .filter((lane) => lane.status === 'RUNNING')
            .map((lane) => processLane(lane.id)),
        );
      }
    };

    it('spreads unique customers evenly over the selected nicks, one lane and one queue per nick', async () => {
      const [second, third] = await nicks(2);
      const rows = [...bookOf(10), ['0908899999']];
      const { campaign } = await importMany([accountId, second, third], rows);
      expect(campaign).toMatchObject({
        status: 'DRAFT',
        total: 11,
        accountId,
        accountIds: [accountId, second, third],
      });
      expect(campaign.lanes.map((lane) => lane.accountId)).toEqual([
        accountId,
        second,
        third,
      ]);
      expect(campaign.lanes.map((lane) => lane.total)).toEqual([4, 4, 3]);
      expect(campaign.lanes.map((lane) => lane.status)).toEqual([
        'DRAFT',
        'DRAFT',
        'DRAFT',
      ]);
      const lanes = await lanesOf(campaign.id);
      const recipients = await recipientRows(campaign.id);
      const perLane = lanes.map(
        (lane) => recipients.filter((row) => row.laneId === lane.id).length,
      );
      expect(perLane).toEqual([4, 4, 3]);
      expect(recipients.slice(0, 10).map((row) => row.laneId)).toEqual(
        [0, 1, 2, 0, 1, 2, 0, 1, 2, 0].map((index) => lanes[index].id),
      );
      expect(new Set(recipients.map((row) => row.phone)).size).toBe(11);
      const imports = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: campaign.id, kind: 'IMPORTED' },
      });
      expect(imports.data).toMatchObject({
        total: 11,
        lanes: [
          { accountId, total: 4 },
          { accountId: second, total: 4 },
          { accountId: third, total: 3 },
        ],
      });
    });

    it('accepts the legacy single account, a list, or both, and rejects nicks the user does not own', async () => {
      const [second] = await nicks(1);
      const { dto, file } = await imported(bookOf(2));
      const legacy = await service.import(owner, dto, file);
      expect(legacy.campaign.lanes).toHaveLength(1);
      const both = await service.import(
        owner,
        {
          ...dto,
          requestId: randomUUID(),
          accountId,
          accountIds: [second, accountId],
        },
        file,
      );
      expect(both.campaign.accountIds).toEqual([accountId, second]);
      await expect(
        service.import(
          owner,
          {
            ...dto,
            requestId: randomUUID(),
            accountId: undefined,
            accountIds: [randomUUID()],
          },
          file,
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service.import(
          owner,
          {
            ...dto,
            requestId: randomUUID(),
            accountId: undefined,
            accountIds: [],
          },
          file,
        ),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('replays a repeated import for the same nicks in any order and refuses a different set', async () => {
      const [second, third] = await nicks(2);
      const requestId = randomUUID();
      const first = await importMany([accountId, second], bookOf(4), requestId);
      const replay = await importMany(
        [second, accountId],
        bookOf(4),
        requestId,
      );
      expect(replay.deduplicated).toBe(true);
      expect(replay.campaign.id).toBe(first.campaign.id);
      await expect(
        importMany([accountId, third], bookOf(4), requestId),
      ).rejects.toMatchObject({ status: 409 });
    });

    it("sends every customer's messages in order from the nick that owns the customer, in parallel and exactly once", async () => {
      const [second, third] = await nicks(2);
      adapter.ready.mockImplementation(
        async (_user, account) => `s:${account}`,
      );
      const rows = bookOf(12);
      const { campaign } = await importMany([accountId, second, third], rows);
      await service.start(owner, campaign.id);
      await drive(campaign.id, 22);
      expect(await service.summary(owner, campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 12 },
        messageCounts: { SENT: 36 },
        progress: { percent: 100, sentMessages: 36 },
      });
      const lanes = await lanesOf(campaign.id);
      expect(lanes.map((lane) => lane.status)).toEqual([
        'COMPLETED',
        'COMPLETED',
        'COMPLETED',
      ]);
      const owners = new Map(
        (await recipientRows(campaign.id)).map((row) => [
          row.phone.replace(/\D/g, ''),
          lanes.find((lane) => lane.id === row.laneId)!.accountId,
        ]),
      );
      const seen = new Map<string, string[]>();
      for (const [, account, uid, text] of adapter.send.mock.calls) {
        expect(account).toBe(owners.get(uid));
        seen.set(uid, [...(seen.get(uid) ?? []), text]);
      }
      expect(adapter.send).toHaveBeenCalledTimes(36);
      for (const [index, row] of rows.entries())
        expect(seen.get(uidOf(row[0]))).toEqual([
          `c${index}-m1`,
          `c${index}-m2`,
          `c${index}-m3`,
        ]);
      expect(
        new Set(adapter.lookup.mock.calls.map((call) => call[1])).size,
      ).toBe(12);
    });

    it('a failing nick pauses only its own lane, keeps its customers, and no other nick takes them over', async () => {
      const [second] = await nicks(1);
      adapter.ready.mockImplementation(
        async (_user, account) => `s:${account}`,
      );
      adapter.lookup.mockImplementation(
        async (session: string, phone: string) => {
          if (session === `s:${second}`)
            throw new BulkProviderError(
              'PROVIDER_AUTH_OR_RESTRICTION',
              'UNKNOWN_ERROR',
              true,
            );
          return { userId: phone.replace(/\D/g, ''), displayName: 'Khách' };
        },
      );
      const { campaign } = await importMany([accountId, second], bookOf(6));
      await service.start(owner, campaign.id);
      await drive(campaign.id, 16);
      const lanes = await lanesOf(campaign.id);
      const healthy = lanes.find((lane) => lane.accountId === accountId)!;
      const blocked = lanes.find((lane) => lane.accountId === second)!;
      expect(healthy.status).toBe('COMPLETED');
      expect(blocked).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'PROVIDER_AUTH_OR_RESTRICTION',
      });
      const summary = await service.summary(owner, campaign.id);
      expect(summary).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'PROVIDER_AUTH_OR_RESTRICTION',
      });
      expect(summary.lanes.map((lane) => lane.status)).toEqual([
        'COMPLETED',
        'PAUSED',
      ]);
      const recipients = await recipientRows(campaign.id);
      const stuck = recipients.filter((row) => row.laneId === blocked.id);
      expect(stuck).toHaveLength(3);
      expect(
        stuck.every((row) => ['PENDING', 'PROCESSING'].includes(row.status)),
      ).toBe(true);
      expect(
        recipients
          .filter((row) => row.laneId === healthy.id)
          .every((row) => row.status === 'SUCCESS'),
      ).toBe(true);
      expect(
        adapter.send.mock.calls.every((call) => call[1] === accountId),
      ).toBe(true);
      expect(adapter.send).toHaveBeenCalledTimes(9);
      const paused = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: campaign.id, kind: 'LANE_PAUSED' },
      });
      expect(paused.data).toMatchObject({
        accountId: second,
        laneId: blocked.id,
        reason: 'PROVIDER_AUTH_OR_RESTRICTION',
      });
      adapter.lookup.mockImplementation(async (_session, phone: string) => ({
        userId: phone.replace(/\D/g, ''),
        displayName: 'Khách',
      }));
      await service.start(owner, campaign.id, 'PAUSED');
      await drive(campaign.id, 16);
      expect(await service.summary(owner, campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 6 },
      });
      expect(
        adapter.send.mock.calls.filter((call) => call[1] === second),
      ).toHaveLength(9);
    });

    it('pauses, resumes and cancels every lane together and releases every nick on cancel', async () => {
      const [second] = await nicks(1);
      const { campaign } = await importMany([accountId, second], bookOf(6));
      await service.start(owner, campaign.id);
      await drive(campaign.id, 2);
      expect(await service.pause(owner, campaign.id)).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'ADMIN_PAUSED',
      });
      expect((await lanesOf(campaign.id)).map((lane) => lane.status)).toEqual([
        'PAUSED',
        'PAUSED',
      ]);
      const sentWhilePaused = adapter.send.mock.calls.length;
      await drive(campaign.id, 3);
      expect(adapter.send).toHaveBeenCalledTimes(sentWhilePaused);
      expect(await service.start(owner, campaign.id, 'PAUSED')).toMatchObject({
        status: 'RUNNING',
      });
      await drive(campaign.id, 1);
      expect(await service.cancel(owner, campaign.id)).toMatchObject({
        status: 'CANCELLED',
        inFlight: false,
      });
      const lanes = await lanesOf(campaign.id);
      expect(lanes.map((lane) => lane.status)).toEqual([
        'CANCELLED',
        'CANCELLED',
      ]);
      expect(lanes.every((lane) => lane.activeAccountId === null)).toBe(true);
      const sent = adapter.send.mock.calls.length;
      await drive(campaign.id, 3);
      expect(adapter.send).toHaveBeenCalledTimes(sent);
      const summary = await service.summary(owner, campaign.id);
      expect(
        (summary.counts.SUCCESS ?? 0) + (summary.counts.CANCELLED ?? 0),
      ).toBe(6);
      const reused = await importMany([accountId, second], bookOf(6));
      await expect(
        service.start(owner, reused.campaign.id),
      ).resolves.toMatchObject({ status: 'RUNNING' });
    });

    it('starts the lane whose nick is free and queues the lane whose nick is busy, moving no customer', async () => {
      const [second] = await nicks(1);
      const busy = await importMany([second], bookOf(2));
      await service.start(owner, busy.campaign.id);
      const wide = await importMany([accountId, second], bookOf(4));
      const started = await service.start(owner, wide.campaign.id);
      expect(started).toMatchObject({ status: 'RUNNING' });
      const lanes = await lanesOf(wide.campaign.id);
      expect(lanes.map((lane) => lane.status)).toEqual([
        'RUNNING',
        'SCHEDULED',
      ]);
      expect(started.lanes[1].queue).toEqual({
        position: 1,
        blockedBy: { campaignId: busy.campaign.id, name: 'Test campaign' },
      });
      expect(
        await db.zaloBulkRecipient.count({
          where: { laneId: lanes[1].id },
        }),
      ).toBe(2);
    });

    it('starts the nicks that are ready, records the offline one, and does not move its customers', async () => {
      const [second] = await nicks(1);
      adapter.ready.mockImplementation(async (_user, account) => {
        if (account === second)
          throw new BulkProviderError('ACCOUNT_OFFLINE', 'UNKNOWN_ERROR', true);
        return `s:${account}`;
      });
      const { campaign } = await importMany([accountId, second], bookOf(4));
      expect(await service.start(owner, campaign.id)).toMatchObject({
        status: 'RUNNING',
      });
      const lanes = await lanesOf(campaign.id);
      expect(lanes.map((lane) => lane.status)).toEqual(['RUNNING', 'PAUSED']);
      expect(lanes[1]).toMatchObject({
        pauseReason: 'ACCOUNT_OFFLINE',
        lastErrorCode: 'ACCOUNT_OFFLINE',
      });
      await drive(campaign.id, 12);
      expect(await service.summary(owner, campaign.id)).toMatchObject({
        status: 'PAUSED',
        pauseReason: 'ACCOUNT_OFFLINE',
        counts: { SUCCESS: 2, PENDING: 2 },
      });
      adapter.ready.mockImplementation(async () => {
        throw new BulkProviderError('ACCOUNT_OFFLINE', 'UNKNOWN_ERROR', true);
      });
      const none = await importMany([accountId, second], bookOf(2));
      await service.cancel(owner, campaign.id);
      await expect(
        service.start(owner, none.campaign.id),
      ).rejects.toMatchObject({
        status: 409,
      });
    });

    it('keeps the per-nick send window independent, so one busy nick never slows another', async () => {
      const [second] = await nicks(1);
      adapter.ready.mockImplementation(
        async (_user, account) => `s:${account}`,
      );
      const history = await importMany([accountId], bookOf(1, 1));
      const holder = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: history.campaign.id },
      });
      for (let index = 0; index < 8; index++)
        await db.zaloBulkMessage.create({
          data: {
            id: randomUUID(),
            recipientId: holder.id,
            position: 20 + index,
            sourceColumn: 1,
            content: 'x',
            status: 'SENT',
            attemptedAt: new Date(Date.now() - index * 1_000),
          },
        });
      const { campaign } = await importMany([accountId, second], bookOf(4, 1));
      await service.start(owner, campaign.id);
      for (let round = 0; round < 4; round++) {
        await db.zaloBulkLane.updateMany({
          where: { campaignId: campaign.id },
          data: { nextActionAt: new Date(0), nextLookupAt: new Date(0) },
        });
        await Promise.all(
          (await lanesOf(campaign.id)).map((lane) => processLane(lane.id)),
        );
      }
      expect(adapter.send.mock.calls.map((call) => call[1])).toEqual([
        second,
        second,
      ]);
      const [blocked] = await lanesOf(campaign.id);
      expect(blocked.nextActionAt.getTime()).toBeGreaterThan(
        Date.now() + 40_000,
      );
    });

    it('flags a customer that is one of the chosen nicks only for that nick, and sends it from the others', async () => {
      const [second] = await nicks(1);
      const own = uniquePhone();
      await claimIdentity(uidOf(own));
      adapter.ready.mockImplementation(
        async (_user, account) => `s:${account}`,
      );
      const { campaign } = await importMany(
        [accountId, second],
        [
          [own, 'self'],
          [uniquePhone(), 'other'],
        ],
      );
      await service.start(owner, campaign.id);
      await drive(campaign.id, 8);
      const rows = await recipientRows(campaign.id);
      expect(
        rows.find((row) => row.phone === `+84${own.slice(1)}`),
      ).toMatchObject({
        status: 'SELF_SEND',
      });
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual(['other']);
    });

    it('lets a new campaign message the same customers again with the same nicks', async () => {
      const [second] = await nicks(1);
      const rows = bookOf(4, 1);
      const first = await importMany([accountId, second], rows);
      await service.start(owner, first.campaign.id);
      await drive(first.campaign.id, 8);
      const again = await importMany([accountId, second], rows);
      await service.start(owner, again.campaign.id);
      await drive(again.campaign.id, 8);
      expect(await service.summary(owner, again.campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 4 },
      });
      expect(adapter.send).toHaveBeenCalledTimes(8);
    });

    const photoA = pngImage(20, 10, 1);
    const photoB = jpegImage(50, 40, 2);
    const photoRows = [
      ['0908811111', 'hello', { picture: photoA }, 'bye'],
      ['0908811112', null, { picture: photoB }, { picture: photoA }],
      ['0908811113', 'x', { picture: photoA }, null],
      ['0908811114', 'y', null, { picture: photoB }],
    ];
    const importPictures = async (
      accountIds: string[],
      rows: FixtureCell[][] = photoRows,
      requestId = randomUUID(),
    ) => {
      const buffer = await pictureWorkbook({
        header: ['SĐT', 'Tin nhắn 1', 'Tin nhắn 2', 'Tin nhắn 3'],
        rows,
      });
      return service.import(
        owner,
        {
          accountIds,
          requestId,
          name: 'Pictures',
          intervalMs: 10_000,
        },
        { buffer, size: buffer.length, originalname: 'pictures.xlsx' },
      );
    };
    const shaOf = (data: Buffer) =>
      createHash('sha256').update(data).digest('hex');

    it('stores each distinct picture once per owner, across customers and campaigns, and links every picture message to it', async () => {
      const [second] = await nicks(1);
      const first = await importPictures([accountId, second]);
      expect(first.images).toEqual({
        unique: 2,
        references: 5,
        ignored: 0,
        failed: 0,
      });
      const assets = await db.zaloBulkAsset.findMany({
        where: { userId: owner },
      });
      expect(assets).toHaveLength(2);
      const bySha = new Map(assets.map((asset) => [asset.sha256, asset]));
      expect(Buffer.from(bySha.get(shaOf(photoA))!.data).equals(photoA)).toBe(
        true,
      );
      expect(bySha.get(shaOf(photoB))).toMatchObject({
        contentType: 'image/jpeg',
        width: 50,
        height: 40,
        size: photoB.length,
      });
      const messages = await db.zaloBulkMessage.findMany({
        where: { recipient: { campaignId: first.campaign.id } },
      });
      const pictures = messages.filter((message) => message.kind === 'IMAGE');
      expect(pictures).toHaveLength(5);
      expect(pictures.every((message) => message.assetId)).toBe(true);
      expect(
        messages
          .filter((message) => message.kind === 'TEXT')
          .every((message) => message.assetId === null),
      ).toBe(true);
      expect(
        pictures.filter(
          (message) => message.assetId === bySha.get(shaOf(photoA))!.id,
        ),
      ).toHaveLength(3);
      const again = await importPictures([accountId]);
      expect(again.campaign.id).not.toBe(first.campaign.id);
      expect(await db.zaloBulkAsset.count({ where: { userId: owner } })).toBe(
        2,
      );
      const event = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: first.campaign.id, kind: 'IMPORTED' },
      });
      expect(event.data).toMatchObject({
        images: { unique: 2, references: 5, ignored: 0, failed: 0 },
      });
    });

    it('replays a picture import by requestId without storing or changing anything', async () => {
      const requestId = randomUUID();
      const first = await importPictures([accountId], photoRows, requestId);
      const replay = await importPictures([accountId], photoRows, requestId);
      expect(replay.deduplicated).toBe(true);
      expect(replay.campaign.id).toBe(first.campaign.id);
      expect(replay.images).toEqual(first.images);
      expect(await db.zaloBulkAsset.count({ where: { userId: owner } })).toBe(
        2,
      );
      await expect(
        importPictures(
          [accountId],
          [
            [...photoRows[0].slice(0, 2), { picture: photoB }, 'bye'],
            ...photoRows.slice(1),
          ],
          requestId,
        ),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('keeps the asset store consistent when two imports save the same picture at once', async () => {
      const store = new ZaloBulkAssetStore(db as PrismaService);
      const image = {
        sha256: shaOf(photoA),
        contentType: 'image/png',
        filename: 'image-race.png',
        size: photoA.length,
        width: 20,
        height: 10,
        data: photoA,
      };
      const [left, right] = await Promise.all([
        store.save(owner, [image]),
        store.save(owner, [image]),
      ]);
      expect(left.get(image.sha256)).toBe(right.get(image.sha256));
      expect(await db.zaloBulkAsset.count({ where: { userId: owner } })).toBe(
        1,
      );
      const loaded = await store.load(left.get(image.sha256)!);
      expect(loaded.buffer.equals(photoA)).toBe(true);
      await expect(store.load(randomUUID())).rejects.toMatchObject({
        code: 'IMAGE_ASSET_MISSING',
      });
    });

    it('defaults old-style message rows to plain text with no picture', async () => {
      const id = await create([['0901234567', 'old']]);
      const message = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: id } },
      });
      expect(message).toMatchObject({ kind: 'TEXT', assetId: null });
    });

    it('sends text and pictures in column order from the owning nick, one tracked result per message', async () => {
      const [second] = await nicks(1);
      const calls: {
        type: 'text' | 'photo';
        account: string;
        uid: string;
        what: string;
      }[] = [];
      let sequence = 0;
      adapter.send.mockImplementation(
        async (_owner: string, account: string, uid: string, text: string) => {
          calls.push({ type: 'text', account, uid, what: text });
          return { messageId: `text-${++sequence}`, warning: null };
        },
      );
      adapter.sendImage.mockImplementation(
        async (_owner: string, account: string, uid: string, asset: string) => {
          calls.push({ type: 'photo', account, uid, what: asset });
          return { messageId: `photo-${++sequence}`, warning: null };
        },
      );
      const { campaign } = await importPictures([accountId, second]);
      const assets = new Map(
        (await db.zaloBulkAsset.findMany({ where: { userId: owner } })).map(
          (asset) => [asset.sha256, asset.id],
        ),
      );
      const a = assets.get(shaOf(photoA))!;
      const b = assets.get(shaOf(photoB))!;
      await service.start(owner, campaign.id);
      await drive(campaign.id, 10);
      const sequenceOf = (phone: string) =>
        calls
          .filter((call) => call.uid === `84${phone.slice(1)}`)
          .map((call) => [call.type, call.what]);
      expect(sequenceOf('0908811111')).toEqual([
        ['text', 'hello'],
        ['photo', a],
        ['text', 'bye'],
      ]);
      expect(sequenceOf('0908811112')).toEqual([
        ['photo', b],
        ['photo', a],
      ]);
      expect(sequenceOf('0908811113')).toEqual([
        ['text', 'x'],
        ['photo', a],
      ]);
      expect(sequenceOf('0908811114')).toEqual([
        ['text', 'y'],
        ['photo', b],
      ]);
      const laneOfUid = new Map(
        (
          await db.zaloBulkRecipient.findMany({
            where: { campaignId: campaign.id },
          })
        ).map((row) => [`84${row.phone.slice(3)}`, row.laneId]),
      );
      const accountOfLane = new Map(
        (await lanesOf(campaign.id)).map((lane) => [lane.id, lane.accountId]),
      );
      expect(
        calls.every(
          (call) =>
            call.account === accountOfLane.get(laneOfUid.get(call.uid)!),
        ),
      ).toBe(true);
      expect(new Set(calls.map((call) => call.account))).toEqual(
        new Set([accountId, second]),
      );
      const summary = await service.summary(owner, campaign.id);
      expect(summary).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 4 },
        messageCounts: { SENT: 9 },
        imageCounts: { SENT: 5 },
        progress: { sentMessages: 9, sentImages: 5 },
      });
      expect(
        summary.lanes.reduce(
          (total, lane) => total + (lane.imageCounts.SENT ?? 0),
          0,
        ),
      ).toBe(5);
      const events = await db.zaloBulkEvent.findMany({
        where: { campaignId: campaign.id, kind: 'MESSAGE_SENT' },
      });
      expect(
        events.filter(
          (event) => (event.data as { kind?: string }).kind === 'IMAGE',
        ),
      ).toHaveLength(5);
      expect(
        events.filter(
          (event) => (event.data as { kind?: string }).kind === 'TEXT',
        ),
      ).toHaveLength(4);
      const recipients = await service.recipients(owner, campaign.id, {
        page: 1,
        limit: 10,
      });
      const kinds = recipients.items.flatMap((item) =>
        (item as { messages: { kind: string; status: string }[] }).messages.map(
          (message) => `${message.kind}:${message.status}`,
        ),
      );
      expect(kinds.filter((kind) => kind === 'IMAGE:SENT')).toHaveLength(5);
      const exported = new Workbook();
      await exported.xlsx.load(
        (await service.export(owner, campaign.id)) as never,
      );
      const cells: string[] = [];
      exported.worksheets[0].eachRow((row) =>
        row.eachCell((cell) => cells.push(String(cell.value))),
      );
      expect(
        cells.filter((cell) => cell.startsWith('[Ảnh] image-')),
      ).toHaveLength(5);
      expect(cells.filter((cell) => /^photo-\d+$/.test(cell))).toHaveLength(5);
    });

    it('a picture failing for one customer ends only that customer; the rest of the campaign is still sent', async () => {
      const [second] = await nicks(1);
      adapter.sendImage.mockImplementation(
        async (_owner: string, _account: string, uid: string) => {
          if (uid === '84908811112')
            throw new BulkProviderError(
              'PROVIDER_UNKNOWN_ERROR',
              'UNKNOWN_ERROR',
              false,
            );
          return { messageId: `photo-${uid}`, warning: null };
        },
      );
      const { campaign } = await importPictures([accountId, second]);
      await service.start(owner, campaign.id);
      await drive(campaign.id, 10);
      const summary = await service.summary(owner, campaign.id);
      expect(summary).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
        counts: { SUCCESS: 3, UNKNOWN_ERROR: 1 },
      });
      const failed = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: campaign.id, phone: '+84908811112' },
        include: { messages: { orderBy: { position: 'asc' } } },
      });
      expect(failed.status).toBe('UNKNOWN_ERROR');
      expect(failed.messages[0]).toMatchObject({
        kind: 'IMAGE',
        status: 'UNKNOWN',
        errorCode: 'PROVIDER_UNKNOWN_ERROR',
      });
      expect(failed.messages[1].status).not.toBe('SENT');
      expect(summary.imageCounts).toMatchObject({ SENT: 3, UNKNOWN: 1 });
      expect(adapter.sendImage).toHaveBeenCalledTimes(4);
    });

    it('skips only a picture whose stored copy was lost, without calling Zalo for it', async () => {
      const { campaign } = await importPictures(
        [accountId],
        [photoRows[0], ['0908811115', null, { picture: photoA }, null]],
      );
      await db.zaloBulkMessage.updateMany({
        where: { recipient: { campaignId: campaign.id }, kind: 'IMAGE' },
        data: { assetId: null },
      });
      await service.start(owner, campaign.id);
      await drive(campaign.id, 10);
      expect(adapter.sendImage).not.toHaveBeenCalled();
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'hello',
        'bye',
      ]);
      const skipped = await db.zaloBulkMessage.findMany({
        where: { recipient: { campaignId: campaign.id }, kind: 'IMAGE' },
      });
      expect(skipped).toHaveLength(2);
      expect(
        skipped.every(
          (message) =>
            message.status === 'SKIPPED' &&
            message.errorCode === 'IMAGE_ASSET_MISSING',
        ),
      ).toBe(true);
      const summary = await service.summary(owner, campaign.id);
      expect(summary).toMatchObject({
        status: 'COMPLETED',
        pauseReason: null,
        counts: { SUCCESS: 1, SKIPPED: 1 },
        messageCounts: { SENT: 2, SKIPPED: 2 },
      });
      const lonely = await db.zaloBulkRecipient.findFirstOrThrow({
        where: { campaignId: campaign.id, phone: '+84908811115' },
      });
      expect(lonely).toMatchObject({
        status: 'SKIPPED',
        errorCode: 'IMAGE_ASSET_MISSING',
      });
      const events = await db.zaloBulkEvent.findMany({
        where: { campaignId: campaign.id, kind: 'MESSAGE_RESULT' },
      });
      expect(
        events.filter(
          (event) =>
            (event.data as { status?: string; kind?: string }).status ===
              'SKIPPED' && (event.data as { kind?: string }).kind === 'IMAGE',
        ),
      ).toHaveLength(2);
    });

    it('imports a workbook with an unusable picture: warns, drops only that message and sends the rest', async () => {
      const forged = Buffer.concat([
        Buffer.from([0x89, 0x01, 0x02, 0x03]),
        Buffer.alloc(32),
      ]);
      const requestId = randomUUID();
      const rows = [
        ['0908833331', 'hello', { picture: forged }, 'bye'],
        ['0908833332', null, { picture: photoA }, null],
      ];
      const first = await importPictures([accountId], rows, requestId);
      const warnings = [
        {
          rowNumber: 2,
          cell: 'C2',
          sourceColumn: 2,
          reason: 'UNSUPPORTED_IMAGE',
        },
      ];
      expect(first.images).toEqual({
        unique: 1,
        references: 1,
        ignored: 0,
        failed: 1,
      });
      expect(first.imageWarnings).toEqual(warnings);
      expect(first.campaign).toMatchObject({ status: 'DRAFT', total: 2 });
      const event = await db.zaloBulkEvent.findFirstOrThrow({
        where: { campaignId: first.campaign.id, kind: 'IMPORTED' },
      });
      expect(event.data).toMatchObject({ imageWarnings: warnings });
      const replay = await importPictures([accountId], rows, requestId);
      expect(replay.deduplicated).toBe(true);
      expect(replay.imageWarnings).toEqual(warnings);
      expect(await db.zaloBulkAsset.count({ where: { userId: owner } })).toBe(
        1,
      );
      await service.start(owner, first.campaign.id);
      await drive(first.campaign.id, 10);
      expect(adapter.send.mock.calls.map((call) => call[3])).toEqual([
        'hello',
        'bye',
      ]);
      expect(adapter.sendImage).toHaveBeenCalledTimes(1);
      expect(await service.summary(owner, first.campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { SUCCESS: 2 },
        messageCounts: { SENT: 3 },
        imageCounts: { SENT: 1 },
      });
    });

    it('recovers a crashed picture upload as unknown and never uploads it a second time', async () => {
      const { campaign } = await importPictures([accountId], [photoRows[1]]);
      await service.start(owner, campaign.id);
      await run(campaign.id);
      const first = await db.zaloBulkMessage.findFirstOrThrow({
        where: { recipient: { campaignId: campaign.id }, position: 0 },
      });
      expect(first.kind).toBe('IMAGE');
      await db.zaloBulkMessage.update({
        where: { id: first.id },
        data: { status: 'SENDING', attemptedAt: new Date() },
      });
      await db.zaloBulkLane.updateMany({
        where: { campaignId: campaign.id },
        data: { leaseToken: randomUUID(), leaseUntil: new Date(0) },
      });
      await run(campaign.id);
      await run(campaign.id);
      expect(adapter.sendImage).not.toHaveBeenCalled();
      expect(
        await db.zaloBulkMessage.findUniqueOrThrow({ where: { id: first.id } }),
      ).toMatchObject({ status: 'UNKNOWN', errorCode: 'SEND_OUTCOME_UNKNOWN' });
      expect(await service.summary(owner, campaign.id)).toMatchObject({
        status: 'COMPLETED',
        counts: { UNKNOWN_ERROR: 1 },
      });
    });

    it('serves a stored picture only to its owner and only through a campaign that uses it', async () => {
      const { campaign } = await importPictures([accountId]);
      const other = await importPictures([accountId], [['0908899999', 'solo']]);
      const asset = await db.zaloBulkAsset.findFirstOrThrow({
        where: { userId: owner, sha256: shaOf(photoB) },
      });
      const served = await service.asset(owner, campaign.id, asset.id);
      expect(served.contentType).toBe('image/jpeg');
      expect(served.data.equals(photoB)).toBe(true);
      await expect(
        service.asset(randomUUID(), campaign.id, asset.id),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service.asset(owner, other.campaign.id, asset.id),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service.asset(owner, campaign.id, randomUUID()),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('is inert until the worker is explicitly enabled', async () => {
      const id = await create();
      const disabled = new ZaloBulkService(
        db as PrismaService,
        workbook,
        adapter as unknown as ZaloBulkAdapter,
        { get: () => 'false' } as unknown as ConfigService,
        signals,
      );
      await expect(disabled.start(owner, id)).rejects.toMatchObject({
        status: 503,
      });
      expect(adapter.send).not.toHaveBeenCalled();
    });
  },
);
