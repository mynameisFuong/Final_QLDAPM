import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ActivityLogService } from './activity-log.service';
import { RecordPageViewDto } from './dto/record-page-view.dto';

/**
 * Behind the global JwtAuthGuard like everything else (no `@Public()`) — a
 * page view is only worth recording for a signed-in user, and the frontend
 * only calls this once `isAuthenticated` is true.
 */
@Controller('activity')
export class ActivityLogController {
  constructor(private readonly activityLog: ActivityLogService) {}

  @Post('page-view')
  @HttpCode(HttpStatus.NO_CONTENT)
  async recordPageView(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RecordPageViewDto,
    @Req() request: Request,
  ): Promise<void> {
    await this.activityLog.record('PAGE_VIEW', {
      userId: user.id,
      path: dto.path,
      metadata: dto.referrer ? { referrer: dto.referrer } : undefined,
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }
}
