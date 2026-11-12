import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable, catchError, throwError } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';

const RECHECK_MS = 30_000;
const OUTDATED_CODES = ['P2021', 'P2022'];

export const isBulkSchemaOutdated = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  OUTDATED_CODES.includes(error.code);

export const bulkSchemaOutdatedError = () =>
  new ServiceUnavailableException({
    error: 'BULK_SCHEMA_OUTDATED',
    message:
      'Cơ sở dữ liệu chưa áp dụng migration mới nhất cho gửi hàng loạt. Quản trị viên cần chạy "npx prisma migrate deploy" hoặc khởi động backend với RUN_MIGRATIONS=true.',
  });

@Injectable()
export class ZaloBulkSchema {
  private readonly logger = new Logger(ZaloBulkSchema.name);
  private ready = false;
  private checkedAt = 0;
  private pending?: Promise<boolean>;

  constructor(private readonly prisma: PrismaService) {}

  get isReady() {
    return this.ready;
  }

  check(): Promise<boolean> {
    if (this.ready || Date.now() - this.checkedAt < RECHECK_MS)
      return Promise.resolve(this.ready);
    this.pending ??= this.probe().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async probe() {
    const probes = [
      () =>
        this.prisma.zaloBulkLane.findFirst({
          select: {
            scheduledAt: true,
            nextLookupAt: true,
            backoffLevel: true,
            failureStreak: true,
            lastErrorCode: true,
          },
        }),
      () =>
        this.prisma.zaloBulkRecipient.findFirst({
          select: { errorDetail: true, lookupAttempts: true, laneId: true },
        }),
      () =>
        this.prisma.zaloBulkMessage.findFirst({
          select: {
            errorDetail: true,
            attemptedAt: true,
            kind: true,
            assetId: true,
          },
        }),
      () => this.prisma.zaloBulkAsset.findFirst({ select: { id: true } }),
      () =>
        this.prisma.zaloBulkSource.findFirst({ select: { campaignId: true } }),
      () =>
        this.prisma.zaloBulkCampaign.findFirst({
          select: { scheduledAt: true, scheduleZone: true },
        }),
      () =>
        this.prisma.zaloBulkLookupCache.findFirst({
          select: { resolvedAt: true },
        }),
      () => this.prisma.zaloBulkEvent.findFirst({ select: { id: true } }),
    ];
    const wasReady = this.ready;
    try {
      for (const probe of probes) await probe();
      this.ready = true;
      if (!wasReady) this.logger.log('Bulk messaging schema is up to date.');
    } catch (error) {
      this.ready = false;
      this.logger.error(
        isBulkSchemaOutdated(error)
          ? 'Bulk messaging schema is outdated: run "npx prisma migrate deploy" (or start with RUN_MIGRATIONS=true). Import and sending are unavailable until then.'
          : 'Bulk messaging schema could not be verified; the database may be unreachable.',
      );
    }
    this.checkedAt = Date.now();
    return this.ready;
  }
}

@Injectable()
export class BulkSchemaInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next
      .handle()
      .pipe(
        catchError((error: unknown) =>
          throwError(() =>
            isBulkSchemaOutdated(error) ? bulkSchemaOutdatedError() : error,
          ),
        ),
      );
  }
}
