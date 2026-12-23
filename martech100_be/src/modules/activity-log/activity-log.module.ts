import { ChannelInterceptor } from '../../common/interceptors/channel.interceptor';
import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ApiActivityLogInterceptor } from '../../common/interceptors/api-activity-log.interceptor';
import { ActivityLogController } from './activity-log.controller';
import { ActivityLogService } from './activity-log.service';

/**
 * Global so any module can inject `ActivityLogService` to record a new kind
 * of event later without adding this module to its own imports. Also wires
 * ApiActivityLogInterceptor as a global APP_INTERCEPTOR here, so every
 * request to every controller — present and future — is audited without
 * touching those controllers at all.
 */
@Global()
@Module({
  controllers: [ActivityLogController],
  providers: [
    ActivityLogService,
    { provide: APP_INTERCEPTOR, useClass: ApiActivityLogInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ChannelInterceptor },
  ],
  exports: [ActivityLogService],
})
export class ActivityLogModule {}
