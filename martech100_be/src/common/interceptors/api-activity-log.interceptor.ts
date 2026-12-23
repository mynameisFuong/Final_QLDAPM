import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { AuthenticatedUser } from '../types/authenticated-user.interface';
import { ActivityLogService } from '../../modules/activity-log/activity-log.service';

/** Pure infra noise, polled every 30s by the Docker healthcheck. */
const SKIP_LOGGING = /\/health(\/|$|\?)/;

/**
 * Audits every HTTP request Nest routes to the same `activity_logs` table as
 * LOGIN_SUCCESS/PAGE_VIEW — who (userId + username), from which IP, called
 * which method/path, with what result. Registered once as a global
 * APP_INTERCEPTOR (see ActivityLogModule), so a brand-new controller or
 * endpoint is audited automatically with zero extra code at the call site.
 *
 * Fire-and-forget: ActivityLogService.record() already swallows its own
 * errors, so a logging failure can never affect the actual response.
 */
@Injectable()
export class ApiActivityLogInterceptor implements NestInterceptor {
  constructor(private readonly activityLog: ActivityLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    if (SKIP_LOGGING.test(request.originalUrl)) {
      return next.handle();
    }

    const response = context.switchToHttp().getResponse<Response>();
    const user = request.user as AuthenticatedUser | undefined;
    const startedAt = Date.now();

    const log = (statusCode: number) =>
      void this.activityLog.record('API_CALL', {
        userId: user?.id ?? null,
        path: request.originalUrl,
        ip: request.ip,
        userAgent: request.headers['user-agent'],
        metadata: {
          ...(request.headers['x-channel-context'] ? {
            channelContext: String(request.headers['x-channel-context']).slice(0, 150),
          } : {}),
          method: request.method,
          statusCode,
          durationMs: Date.now() - startedAt,
          username: user?.username,
        },
      });

    return next.handle().pipe(
      tap({
        next: () => log(response.statusCode),
        error: (error: unknown) =>
          log((error as { status?: number })?.status ?? 500),
      }),
    );
  }
}
