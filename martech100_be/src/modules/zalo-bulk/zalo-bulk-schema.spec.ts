import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { lastValueFrom, of, throwError } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import {
  BulkSchemaInterceptor,
  ZaloBulkSchema,
  bulkSchemaOutdatedError,
} from './zalo-bulk-schema';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

const missingColumn = () =>
  new Prisma.PrismaClientKnownRequestError('The column does not exist', {
    code: 'P2022',
    clientVersion: 'test',
  });

function prismaWith(campaign: jest.Mock) {
  const model = () => ({ findFirst: jest.fn().mockResolvedValue(null) });
  return {
    zaloBulkLane: { findFirst: campaign },
    zaloBulkRecipient: model(),
    zaloBulkMessage: model(),
    zaloBulkAsset: model(),
    zaloBulkSource: model(),
    zaloBulkCampaign: model(),
    zaloBulkLookupCache: model(),
    zaloBulkEvent: model(),
  } as unknown as PrismaService;
}

describe('bulk schema guard', () => {
  afterEach(() => jest.useRealTimers());

  it('is ready only when every bulk table has the columns the code needs', async () => {
    const campaign = jest.fn().mockResolvedValue(null);
    const schema = new ZaloBulkSchema(prismaWith(campaign));
    expect(schema.isReady).toBe(false);
    await expect(schema.check()).resolves.toBe(true);
    expect(schema.isReady).toBe(true);
    await schema.check();
    expect(campaign).toHaveBeenCalledTimes(1);
  });

  it('reports an outdated schema without throwing and re-checks after the interval', async () => {
    jest.useFakeTimers();
    const campaign = jest
      .fn()
      .mockRejectedValueOnce(missingColumn())
      .mockResolvedValue(null);
    const schema = new ZaloBulkSchema(prismaWith(campaign));
    await expect(schema.check()).resolves.toBe(false);
    await expect(schema.check()).resolves.toBe(false);
    expect(campaign).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(30_001);
    await expect(schema.check()).resolves.toBe(true);
    expect(campaign).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent checks into one probe', async () => {
    const campaign = jest.fn().mockResolvedValue(null);
    const schema = new ZaloBulkSchema(prismaWith(campaign));
    await Promise.all([schema.check(), schema.check(), schema.check()]);
    expect(campaign).toHaveBeenCalledTimes(1);
  });

  it('treats an unreachable database as not ready rather than crashing', async () => {
    const schema = new ZaloBulkSchema(
      prismaWith(
        jest.fn().mockRejectedValue(new Error('connect ECONNREFUSED')),
      ),
    );
    await expect(schema.check()).resolves.toBe(false);
  });
});

describe('bulk schema interceptor', () => {
  const interceptor = new BulkSchemaInterceptor();

  it('turns a missing column or table into an actionable 503', async () => {
    for (const code of ['P2021', 'P2022']) {
      const error = new Prisma.PrismaClientKnownRequestError('missing', {
        code,
        clientVersion: 'test',
      });
      await expect(
        lastValueFrom(
          interceptor.intercept(
            {} as never,
            { handle: () => throwError(() => error) } as never,
          ),
        ),
      ).rejects.toMatchObject({
        status: 503,
        response: { error: 'BULK_SCHEMA_OUTDATED' },
      });
    }
    expect(bulkSchemaOutdatedError().getResponse()).toMatchObject({
      message: expect.stringContaining('prisma migrate deploy'),
    });
  });

  it('leaves every other failure and every success untouched', async () => {
    const other = new Error('boom');
    await expect(
      lastValueFrom(
        interceptor.intercept(
          {} as never,
          { handle: () => throwError(() => other) } as never,
        ),
      ),
    ).rejects.toBe(other);
    await expect(
      lastValueFrom(
        interceptor.intercept({} as never, { handle: () => of('ok') } as never),
      ),
    ).resolves.toBe('ok');
  });
});

describe('bulk service and worker readiness', () => {
  const build = (flag: string | undefined, ready: boolean) => {
    const schema = {
      isReady: ready,
      check: jest.fn().mockImplementation(async () => schema.isReady),
    };
    const workbook = { parseWorkbook: jest.fn() };
    const prisma = { zaloPersonalConnection: { findFirst: jest.fn() } };
    const service = new ZaloBulkService(
      prisma as unknown as PrismaService,
      workbook as unknown as ZaloBulkWorkbookService,
      {} as ZaloBulkAdapter,
      { get: () => flag } as unknown as ConfigService,
      new ZaloBulkSignals(),
      schema as unknown as ZaloBulkSchema,
    );
    return { service, schema, workbook, prisma };
  };

  it('requests the worker unless it is explicitly switched off', () => {
    expect(build(undefined, true).service.workerRequested).toBe(true);
    expect(build('true', true).service.workerRequested).toBe(true);
    expect(build('false', true).service.workerRequested).toBe(false);
  });

  it('is enabled only when requested and the schema is ready', () => {
    expect(build(undefined, true).service.workerEnabled).toBe(true);
    expect(build(undefined, false).service.workerEnabled).toBe(false);
    expect(build('false', true).service.workerEnabled).toBe(false);
  });

  it('refuses an import before touching the file or the database when the schema is outdated', async () => {
    const { service, workbook, prisma } = build(undefined, false);
    await expect(
      service.import(
        'owner',
        { name: 'x', accountId: 'a', requestId: 'r', intervalMs: 10_000 },
        undefined,
      ),
    ).rejects.toMatchObject({
      status: 503,
      response: { error: 'BULK_SCHEMA_OUTDATED' },
    });
    expect(workbook.parseWorkbook).not.toHaveBeenCalled();
    expect(prisma.zaloPersonalConnection.findFirst).not.toHaveBeenCalled();
  });

  it('keeps the worker idle, and re-checks the schema, until the migrations arrive', async () => {
    const { service, schema } = build(undefined, false);
    const prisma = {
      $queryRaw: jest.fn(),
      zaloBulkCampaign: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const worker = new ZaloBulkWorker(
      prisma as unknown as PrismaService,
      {} as ZaloBulkAdapter,
      service,
      new ZaloBulkSignals(),
    );
    await worker.tick();
    expect(schema.check).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    schema.isReady = true;
    prisma.$queryRaw.mockResolvedValue([{ now: new Date() }]);
    await worker.tick();
    expect(prisma.zaloBulkCampaign.findMany).toHaveBeenCalledTimes(1);
  });

  it('never checks the schema or scans when the worker is switched off', async () => {
    const { service, schema } = build('false', true);
    const prisma = { $queryRaw: jest.fn() };
    const worker = new ZaloBulkWorker(
      prisma as unknown as PrismaService,
      {} as ZaloBulkAdapter,
      service,
      new ZaloBulkSignals(),
    );
    await worker.tick();
    expect(schema.check).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
