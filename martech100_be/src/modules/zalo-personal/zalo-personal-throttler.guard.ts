import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerLimitDetail, ThrottlerGuard } from '@nestjs/throttler';

/** Keeps endpoint rate limits while returning a user-facing, non-raw error. */
@Injectable()
export class ZaloPersonalThrottlerGuard extends ThrottlerGuard {
  protected getErrorMessage(
    _context: ExecutionContext,
    _detail: ThrottlerLimitDetail,
  ): Promise<string> {
    return Promise.resolve('Bạn thao tác quá nhanh. Vui lòng thử lại sau.');
  }
}
