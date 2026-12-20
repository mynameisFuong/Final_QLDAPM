import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';
import { ZaloBulkController } from './zalo-bulk.controller';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

class TestIdentityGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const incoming = context.switchToHttp().getRequest();
    const role = incoming.headers['x-test-role'];
    if (!role) throw new UnauthorizedException();
    incoming.user = {
      id: incoming.headers['x-test-user'] ?? 'owner',
      role,
    };
    return true;
  }
}

describe('bulk admin HTTP boundary', () => {
  let app: INestApplication;
  const personal = { listAccounts: jest.fn() };
  const bulk = {
    localDemoAccounts: jest.fn().mockResolvedValue([]),
    import: jest.fn(),
    summary: jest.fn(),
    start: jest.fn(),
    export: jest.fn(),
    asset: jest.fn(),
    schedule: jest.fn(),
    unschedule: jest.fn(),
    queue: jest.fn(),
    source: jest.fn(),
  };
  const workbook = new ZaloBulkWorkbookService();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [ZaloBulkController],
      providers: [
        ThrottlerStorageService,
        { provide: ZaloBulkService, useValue: bulk },
        { provide: ZaloBulkWorkbookService, useValue: workbook },
        { provide: ZaloPersonalService, useValue: personal },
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
    bulk.import.mockResolvedValue({ campaign: { status: 'DRAFT' } });
    bulk.summary.mockResolvedValue({ status: 'DRAFT' });
  });
  afterAll(async () => {
    await app?.close();
  });

  it('marks only the owned bulk demo nick usable on the bulk-specific account route', async () => {
    personal.listAccounts.mockResolvedValue({
      accounts: [
        {
          accountId: 'demo',
          connected: false,
          usable: false,
          status: 'expired',
        },
        {
          accountId: 'real',
          connected: false,
          usable: false,
          status: 'expired',
        },
      ],
      limit: 5,
    });
    bulk.localDemoAccounts.mockResolvedValueOnce([{ id: 'demo' }]);
    const response = await request(app.getHttpServer())
      .get('/zalo-personal/bulk-campaigns/accounts')
      .set('x-test-role', 'admin')
      .expect(200);
    expect(response.body.accounts[0]).toMatchObject({
      connected: true,
      usable: true,
      demo: true,
    });
    expect(response.body.accounts[1]).toMatchObject({
      connected: false,
      status: 'expired',
    });
    expect(bulk.localDemoAccounts).toHaveBeenCalledWith('owner');
  });

  it('requires authentication and admin role', async () => {
    const path = `/zalo-personal/bulk-campaigns/${randomUUID()}`;
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer())
      .get(path)
      .set('x-test-role', 'member')
      .expect(403);
    await request(app.getHttpServer())
      .get(path)
      .set('x-test-role', 'admin')
      .expect(200);
  });
  it('does not accept a missing/invalid accountId or invalid/duplicate sequence', async () => {
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/import')
      .set('x-test-role', 'admin')
      .field('requestId', randomUUID())
      .field('accountId', 'invalid')
      .field('name', 'campaign')
      .field('messageOrder', '[1,1,9]')
      .attach('file', Buffer.from('x'), 'customers.xlsx')
      .expect(400);
    expect(bulk.import).not.toHaveBeenCalled();
  });
  it('validates multipart and calls import without starting it', async () => {
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/import')
      .set('x-test-role', 'admin')
      .field('requestId', randomUUID())
      .field('accountId', randomUUID())
      .field('name', 'campaign')
      .field('messageOrder', '[3,1,2]')
      .attach('file', await workbook.template(), 'customers.xlsx')
      .expect(201);
    expect(bulk.import).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ messageOrder: [3, 1, 2], intervalMs: 30000 }),
      expect.objectContaining({ originalname: 'customers.xlsx' }),
      expect.any(AbortSignal),
    );
    expect(bulk.start).not.toHaveBeenCalled();
  });
  it.each([
    ['a JSON array', (ids: string[]) => JSON.stringify(ids)],
    ['a comma separated list', (ids: string[]) => ids.join(',')],
  ])('accepts several nicks as %s in one field', async (_label, encode) => {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    bulk.import.mockClear();
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/import')
      .set('x-test-role', 'admin')
      .field('requestId', randomUUID())
      .field('accountIds', encode(ids))
      .field('name', 'campaign')
      .attach('file', await workbook.template(), 'customers.xlsx')
      .expect(201);
    expect(bulk.import).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ accountIds: ids }),
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(bulk.import.mock.calls[0][1].accountId).toBeUndefined();
  });
  it('requires at least one valid nick and refuses duplicates or invalid ids', async () => {
    const attempt = (fields: Record<string, string>) => {
      const call = request(app.getHttpServer())
        .post('/zalo-personal/bulk-campaigns/import')
        .set('x-test-role', 'admin')
        .set('x-test-user', randomUUID())
        .field('requestId', randomUUID())
        .field('name', 'campaign');
      for (const [key, value] of Object.entries(fields)) call.field(key, value);
      return call.attach('file', Buffer.from('x'), 'customers.xlsx');
    };
    const id = randomUUID();
    bulk.import.mockClear();
    await attempt({}).expect(400);
    await attempt({ accountIds: '[]' }).expect(400);
    await attempt({ accountIds: `${id},${id}` }).expect(400);
    await attempt({ accountIds: `${id},not-a-uuid` }).expect(400);
    await attempt({ accountIds: 'not-json-[' }).expect(400);
    expect(bulk.import).not.toHaveBeenCalled();
  });
  it('rejects oversized files before the import service', async () => {
    const before = bulk.import.mock.calls.length;
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/import')
      .set('x-test-role', 'admin')
      .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), 'customers.xlsx')
      .expect(413);
    expect(bulk.import).toHaveBeenCalledTimes(before);
  });
  it('imports with a schedule time and validates the schedule routes', async () => {
    bulk.import.mockClear();
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/import')
      .set('x-test-role', 'admin')
      .set('x-test-user', 'scheduler')
      .field('requestId', randomUUID())
      .field('accountId', randomUUID())
      .field('name', 'campaign')
      .field('scheduledAt', '2026-12-25T09:00')
      .attach('file', await workbook.template(), 'customers.xlsx')
      .expect(201);
    expect(bulk.import).toHaveBeenCalledWith(
      'scheduler',
      expect.objectContaining({ scheduledAt: '2026-12-25T09:00' }),
      expect.anything(),
      expect.any(AbortSignal),
    );
    const id = randomUUID();
    const path = `/zalo-personal/bulk-campaigns/${id}`;
    bulk.schedule.mockResolvedValue({ status: 'SCHEDULED' });
    bulk.unschedule.mockResolvedValue({ status: 'DRAFT' });
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .send({ scheduledAt: '2026-12-25T09:00' })
      .expect(401);
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .set('x-test-role', 'member')
      .send({ scheduledAt: '2026-12-25T09:00' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .set('x-test-role', 'admin')
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .set('x-test-role', 'admin')
      .send({ scheduledAt: 'x'.repeat(41) })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .set('x-test-role', 'admin')
      .send({ scheduledAt: '2026-12-25T09:00', extra: true })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${path}/schedule`)
      .set('x-test-role', 'admin')
      .send({ scheduledAt: '2026-12-25T09:00' })
      .expect(200, { status: 'SCHEDULED' });
    expect(bulk.schedule).toHaveBeenCalledWith('owner', id, '2026-12-25T09:00');
    await request(app.getHttpServer())
      .post(`${path}/unschedule`)
      .set('x-test-role', 'admin')
      .expect(200, { status: 'DRAFT' });
    expect(bulk.unschedule).toHaveBeenCalledWith('owner', id);
    await request(app.getHttpServer())
      .post('/zalo-personal/bulk-campaigns/not-a-uuid/schedule')
      .set('x-test-role', 'admin')
      .send({ scheduledAt: '2026-12-25T09:00' })
      .expect(400);
  });

  it('lists the per-nick queue privately and downloads the original workbook', async () => {
    bulk.queue.mockResolvedValue({
      timezone: 'Asia/Ho_Chi_Minh',
      accounts: [],
    });
    const queue = await request(app.getHttpServer())
      .get('/zalo-personal/bulk-campaigns/queue')
      .set('x-test-role', 'admin')
      .expect(200);
    expect(queue.headers['cache-control']).toContain('no-store');
    expect(queue.body.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(bulk.queue).toHaveBeenCalledWith('owner');
    const id = randomUUID();
    const bytes = Buffer.from('PK-original');
    bulk.source.mockResolvedValue({ fileName: 'Khách hàng.xlsx', data: bytes });
    const source = await request(app.getHttpServer())
      .get(`/zalo-personal/bulk-campaigns/${id}/source`)
      .set('x-test-role', 'admin')
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(source.headers['content-type']).toContain('spreadsheetml');
    expect(source.headers['content-disposition']).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent('Khách hàng.xlsx')}`,
    );
    expect(source.headers['cache-control']).toContain('no-store');
    expect((source.body as Buffer).equals(bytes)).toBe(true);
    expect(bulk.source).toHaveBeenCalledWith('owner', id);
  });

  it('serves a stored picture inline with hardened, privately cacheable headers to admins only', async () => {
    const id = randomUUID();
    const assetId = randomUUID();
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x01]);
    bulk.asset.mockResolvedValue({ contentType: 'image/jpeg', data: bytes });
    const path = `/zalo-personal/bulk-campaigns/${id}/assets/${assetId}`;
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer())
      .get(path)
      .set('x-test-role', 'member')
      .expect(403);
    const response = await request(app.getHttpServer())
      .get(path)
      .set('x-test-role', 'admin')
      .expect(200);
    expect(response.headers).toMatchObject({
      'content-type': expect.stringContaining('image/jpeg'),
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff',
      'cache-control': expect.stringContaining('private'),
      'content-security-policy': expect.stringContaining('sandbox'),
    });
    expect(Buffer.from(response.body).equals(bytes)).toBe(true);
    expect(bulk.asset).toHaveBeenCalledWith('owner', id, assetId);
    await request(app.getHttpServer())
      .get(`/zalo-personal/bulk-campaigns/${id}/assets/not-a-uuid`)
      .set('x-test-role', 'admin')
      .expect(400);
  });
  it('downloads a real XLSX template with private cache headers', async () => {
    const response = await request(app.getHttpServer())
      .get('/zalo-personal/bulk-campaigns/template')
      .set('x-test-role', 'admin')
      .expect(200);
    expect(response.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-disposition']).toContain(
      'zalo-bulk-template.xlsx',
    );
  });
});
