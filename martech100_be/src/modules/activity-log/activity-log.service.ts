import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface RecordActivityOptions {
  userId?: string | null;
  path?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}

/**
 * Append-only activity log — login attempts today, any other `type` of
 * tracked event later. Never lets a logging failure break the caller: every
 * write is best-effort, caught and logged rather than thrown.
 */
@Injectable()
export class ActivityLogService {
  private readonly logger = new Logger(ActivityLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(
    type: string,
    options: RecordActivityOptions = {},
  ): Promise<void> {
    try {
      await this.prisma.activityLog.create({
        data: {
          type,
          userId: options.userId ?? null,
          path: options.path,
          metadata: options.metadata as Prisma.InputJsonValue | undefined,
          ip: options.ip,
          userAgent: options.userAgent,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Không ghi được activity log (${type}): ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }
}
