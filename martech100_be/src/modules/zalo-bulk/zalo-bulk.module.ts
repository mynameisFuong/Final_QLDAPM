import { Module } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { ZaloPersonalModule } from '../zalo-personal/zalo-personal.module';
import { ZaloInboxModule } from '../zalo-inbox/zalo-inbox.module';
import { ZaloBulkController } from './zalo-bulk.controller';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkService } from './zalo-bulk.service';
import { ZaloBulkWorker } from './zalo-bulk.worker';
import { ZaloBulkScheduler } from './zalo-bulk-schedule';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import { BulkSchemaInterceptor, ZaloBulkSchema } from './zalo-bulk-schema';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';
import { ZaloBulkThrottlerGuard } from './zalo-bulk-throttler.guard';

@Module({
  imports: [ZaloPersonalModule, ZaloInboxModule],
  controllers: [ZaloBulkController],
  providers: [
    ZaloBulkAdapter,
    ZaloBulkService,
    ZaloBulkWorker,
    ZaloBulkScheduler,
    ZaloBulkSignals,
    ZaloBulkSchema,
    BulkSchemaInterceptor,
    ZaloBulkWorkbookService,
    ZaloBulkThrottlerGuard,
    ThrottlerStorageService,
  ],
  exports: [ZaloBulkSignals],
})
export class ZaloBulkModule {}
