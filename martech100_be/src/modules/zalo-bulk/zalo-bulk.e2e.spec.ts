import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import { Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import request from 'supertest';
import {
  jpegImage,
  pictureWorkbook,
  pngImage,
} from '../../test-setup/zalo-bulk-xlsx';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkController } from './zalo-bulk.controller';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkAssetStore } from './zalo-bulk-assets';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

jest.setTimeout(180_000);
const testUrl = process.env.ZALO_BULK_TEST_DATABASE_URL;
const realFile = process.env.ZALO_BULK_TEST_XLSX;
const integration = testUrl ? describe : describe.skip;
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const base = '/zalo-personal/bulk-campaigns';

class TestIdentityGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const incoming = context.switchToHttp().getRequest();
    incoming.user = { id: incoming.headers['x-test-user'], role: 'admin' };
    return true;
  }
}

integration('bulk text and picture campaigns through the HTTP API', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let worker: ZaloBulkWorker;
  let store: ZaloBulkAssetStore;
  let owner: string;
  let nicks: string[];
  const owners: string[] = [];
  const calls: {
    type: 'text' | 'photo';
    account: string;
    uid: string;
    what: string;
  }[] = [];

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: testUrl } } });
    await db.$connect();
    store = new ZaloBulkAssetStore(db as PrismaService);
    const adapter = {
      ready: async (_user: string, account: string) => `session:${account}`,
      lookup: async (_session: string, phone: string) => ({
        userId: phone.replace(/\D/g, ''),
        displayName: 'Khách',
      }),
      prepare: async () => undefined,
      send: async (
        _user: string,
        account: string,
        uid: string,
        text: string,
      ) => {
        calls.push({ type: 'text', account, uid, what: text });
        return { messageId: `text-${calls.length}`, warning: null };
      },
      sendImage: async (
        _user: string,
        account: string,
        uid: string,
        assetId: string,
      ) => {
        const attachment = await store.load(assetId);
        calls.push({
          type: 'photo',
          account,
          uid,
          what: sha(attachment.buffer),
        });
        return { messageId: `photo-${calls.length}`, warning: null };
      },
    };
    const signals = new ZaloBulkSignals();
    const workbook = new ZaloBulkWorkbookService(testUrl);
    const service = new ZaloBulkService(
      db as PrismaService,
      workbook,
      adapter as unknown as ZaloBulkAdapter,
      { get: () => 'true' } as unknown as ConfigService,
      signals,
    );
    worker = new ZaloBulkWorker(
      db as PrismaService,
      adapter as unknown as ZaloBulkAdapter,
      service,
      signals,
    );
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [ZaloBulkController],
      providers: [
        ThrottlerStorageService,
        { provide: ZaloBulkService, useValue: service },
        { provide: ZaloBulkWorkbookService, useValue: workbook },
        { provide: ZaloPersonalService, useValue: { listAccounts: jest.fn() } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useClass(TestIdentityGuard)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  beforeEach(async () => {
    calls.length = 0;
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
  });

  afterAll(async () => {
    await app?.close();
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
    await db.zaloBulkAsset.deleteMany({ where: { userId: { in: owners } } });
    await db.zaloBulkEvent.deleteMany({ where: { campaignId: { in: ids } } });
    await db.zaloBulkRecipient.deleteMany({
      where: { campaignId: { in: ids } },
    });
    await db.zaloBulkLane.deleteMany({ where: { campaignId: { in: ids } } });
    await db.zaloBulkCampaign.deleteMany({ where: { id: { in: ids } } });
    await db.zaloPersonalConnection.deleteMany({
      where: { userId: { in: owners } },
    });
    await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.$disconnect();
  });

  const api = (method: 'get' | 'post', path: string) =>
    request(app.getHttpServer())
      [method](`${base}${path}`)
      .set('x-test-user', owner);

  const importFile = (buffer: Buffer, accountIds: string[]) => {
    const call = api('post', '/import')
      .field('requestId', randomUUID())
      .field('name', 'Chiến dịch chữ và ảnh')
      .field('intervalMs', '10000');
    accountIds.forEach((id) => call.field('accountIds', id));
    return call.attach('file', buffer, 'customers.xlsx');
  };

  async function drive(
    id: string,
    rounds: number,
    observe: () => Promise<void>,
  ) {
    for (let round = 0; round < rounds; round++) {
      await db.$executeRaw(
        Prisma.sql`UPDATE zalo_bulk_messages m JOIN zalo_bulk_recipients r ON r.id = m.recipient_id SET m.attempted_at = NOW(3) - INTERVAL 5 MINUTE WHERE m.attempted_at IS NOT NULL AND r.campaign_id = ${id}`,
      );
      const live = await db.zaloBulkLane.findMany({
        where: { campaignId: id, status: 'RUNNING' },
      });
      if (!live.length) return;
      await db.zaloBulkLane.updateMany({
        where: { campaignId: id, status: 'RUNNING' },
        data: { nextActionAt: new Date(0), nextLookupAt: new Date(0) },
      });
      await Promise.all(
        live.map((lane) =>
          (
            worker as unknown as { process(laneId: string): Promise<void> }
          ).process(lane.id),
        ),
      );
      await observe();
    }
  }

  it('imports, previews, sends in column order over several nicks and reports real statuses, warning about a bad picture without refusing the file', async () => {
    const logo = pngImage(40, 30, 3);
    const banner = jpegImage(640, 360, 4);
    const forged = Buffer.concat([
      Buffer.from([0x89, 1, 2, 3]),
      Buffer.alloc(40),
    ]);
    const buffer = await pictureWorkbook({
      header: ['SĐT', 'Tin nhắn 1', 'Tin nhắn 2', 'Tin nhắn 3', 'Tin nhắn 4'],
      rows: [
        [
          '0907700001',
          'Xin chào 1',
          { picture: logo },
          'Chốt đơn 1',
          { picture: banner },
        ],
        [
          '0907700002',
          'Xin chào 2',
          { picture: forged },
          'Chốt đơn 2',
          { picture: banner },
        ],
        ['0907700003', null, { picture: logo }, null, null],
        ['0907700004', 'Chỉ chữ', null, null, null],
        ['0907700005', null, { picture: forged }, null, null],
        [
          '0907700006',
          'Xin chào 6',
          { picture: logo },
          null,
          { picture: banner },
        ],
      ],
    });

    const imported = await importFile(buffer, nicks).expect(201);
    expect(imported.body.images).toEqual({
      unique: 2,
      references: 6,
      ignored: 0,
      failed: 2,
    });
    expect(imported.body.imageWarnings).toEqual([
      {
        rowNumber: 3,
        cell: 'C3',
        sourceColumn: 2,
        reason: 'UNSUPPORTED_IMAGE',
      },
      {
        rowNumber: 6,
        cell: 'C6',
        sourceColumn: 2,
        reason: 'UNSUPPORTED_IMAGE',
      },
    ]);
    const id = imported.body.campaign.id as string;
    expect(imported.body.campaign).toMatchObject({
      status: 'DRAFT',
      total: 6,
      messageCounts: { PENDING: 12 },
      imageCounts: { PENDING: 6 },
    });
    expect(
      imported.body.campaign.lanes.reduce(
        (total: number, lane: { total: number }) => total + lane.total,
        0,
      ),
    ).toBe(6);
    expect(imported.body.campaign.lanes).toHaveLength(3);
    expect(calls).toHaveLength(0);

    const draft = await api(
      'get',
      `/${id}/recipients?page=1&limit=50&includeMessages=false`,
    ).expect(200);
    expect(draft.body.items).toHaveLength(6);
    const lonely = draft.body.items.find(
      (item: { phone: string }) => item.phone === '+84907700005',
    );
    expect(lonely).toMatchObject({
      status: 'SKIPPED',
      errorCode: 'NO_MESSAGE_CONTENT',
    });
    const first = draft.body.items.find(
      (item: { phone: string }) => item.phone === '+84907700001',
    );
    const preview = await api(
      'get',
      `/${id}/recipients/${first.id}/messages?page=1&limit=50`,
    ).expect(200);
    expect(
      preview.body.items.map((item: Record<string, unknown>) => [
        item.position,
        item.sourceColumn,
        item.kind,
        item.status,
      ]),
    ).toEqual([
      [0, 1, 'TEXT', 'PENDING'],
      [1, 2, 'IMAGE', 'PENDING'],
      [2, 3, 'TEXT', 'PENDING'],
      [3, 4, 'IMAGE', 'PENDING'],
    ]);
    const shown = await api(
      'get',
      `/${id}/assets/${preview.body.items[1].assetId}`,
    )
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(shown.headers['content-type']).toContain('image/png');
    expect((shown.body as Buffer).equals(logo)).toBe(true);

    await api('post', `/${id}/start`).expect(200);
    const seen: number[] = [];
    await drive(id, 12, async () => {
      const state = await api('get', `/${id}`).expect(200);
      seen.push(state.body.progress.sentMessages);
    });
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(12);

    const done = await api('get', `/${id}`).expect(200);
    expect(done.body).toMatchObject({
      status: 'COMPLETED',
      counts: { SUCCESS: 5, SKIPPED: 1 },
      messageCounts: { SENT: 12 },
      imageCounts: { SENT: 6 },
      progress: { sentMessages: 12, sentImages: 6 },
    });
    const sequenceOf = (suffix: string) =>
      calls
        .filter((call) => call.uid === `849077000${suffix}`)
        .map((call) =>
          call.type === 'text' ? call.what : `photo:${call.what.slice(0, 6)}`,
        );
    expect(sequenceOf('01')).toEqual([
      'Xin chào 1',
      `photo:${sha(logo).slice(0, 6)}`,
      'Chốt đơn 1',
      `photo:${sha(banner).slice(0, 6)}`,
    ]);
    expect(sequenceOf('02')).toEqual([
      'Xin chào 2',
      'Chốt đơn 2',
      `photo:${sha(banner).slice(0, 6)}`,
    ]);
    expect(sequenceOf('05')).toEqual([]);
    const accountOf = new Map<string, Set<string>>();
    for (const call of calls)
      accountOf.set(
        call.uid,
        (accountOf.get(call.uid) ?? new Set()).add(call.account),
      );
    expect(
      [...accountOf.values()].every((accounts) => accounts.size === 1),
    ).toBe(true);
    expect(new Set(calls.map((call) => call.account)).size).toBe(3);

    const results = await api(
      'get',
      `/${id}/recipients?page=1&limit=50&includeMessages=false`,
    ).expect(200);
    expect(
      results.body.items.map(
        (item: { phone: string; status: string; sentMessages: number }) => [
          item.phone.slice(-1),
          item.status,
          item.sentMessages,
        ],
      ),
    ).toEqual([
      ['1', 'SUCCESS', 4],
      ['2', 'SUCCESS', 3],
      ['3', 'SUCCESS', 1],
      ['4', 'SUCCESS', 1],
      ['5', 'SKIPPED', 0],
      ['6', 'SUCCESS', 3],
    ]);
    const exported = await api('get', `/${id}/export`).expect(200);
    expect(exported.headers['content-type']).toContain('spreadsheetml');
  });

  const real = realFile ? it : it.skip;
  real(
    'sends the real workbook in order over three nicks with every status updated',
    async () => {
      const buffer = readFileSync(realFile!);
      const imported = await importFile(buffer, nicks).expect(201);
      const id = imported.body.campaign.id as string;
      expect(imported.body.imageWarnings).toEqual([]);
      await api('post', `/${id}/start`).expect(200);
      await drive(id, 30, async () => undefined);
      const done = await api('get', `/${id}`).expect(200);
      expect(done.body.status).toBe('COMPLETED');
      expect(done.body.progress.sentMessages).toBe(
        done.body.progress.totalMessages,
      );
      expect(done.body.progress.sentImages).toBe(done.body.imageCounts.SENT);
      const sequences = new Map<string, string[]>();
      for (const call of calls)
        sequences.set(call.uid, [
          ...(sequences.get(call.uid) ?? []),
          call.type,
        ]);
      for (const order of sequences.values()) {
        const firstPhoto = order.indexOf('photo');
        expect(order.slice(firstPhoto).every((type) => type === 'photo')).toBe(
          true,
        );
      }
    },
  );
});
