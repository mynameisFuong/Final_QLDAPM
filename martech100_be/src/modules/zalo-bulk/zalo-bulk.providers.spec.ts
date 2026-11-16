import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkSchema } from './zalo-bulk-schema';
import { ZaloBulkScheduler } from './zalo-bulk-schedule';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

describe('bulk provider graph', () => {
  it('resolves the service, worker, signals and workbook with their module wiring', async () => {
    const module = await Test.createTestingModule({
      providers: [
        ZaloBulkService,
        ZaloBulkWorker,
        ZaloBulkScheduler,
        ZaloBulkSignals,
        ZaloBulkSchema,
        ZaloBulkWorkbookService,
        { provide: PrismaService, useValue: {} },
        { provide: ZaloBulkAdapter, useValue: {} },
        {
          provide: ConfigService,
          useValue: { get: () => 'true' },
        },
      ],
    }).compile();
    const signals = module.get(ZaloBulkSignals);
    expect(module.get(ZaloBulkService)).toBeDefined();
    expect(module.get(ZaloBulkWorker)).toBeDefined();
    const seen: string[] = [];
    const subscription = signals.changes$.subscribe((id) => seen.push(id));
    signals.publish('campaign');
    subscription.unsubscribe();
    expect(seen).toEqual(['campaign']);
    await module.close();
  });
});
