import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerStorageService } from '@nestjs/throttler';

@Injectable()
export class ZaloBulkThrottlerGuard extends ThrottlerGuard {
  constructor(
    @Inject(ThrottlerStorageService) storage: ThrottlerStorageService,
    @Inject(Reflector) reflector: Reflector,
  ) {
    super([{ name: 'default', ttl: 60_000, limit: 60 }], storage, reflector);
  }

  protected getTracker(request: {
    user?: { id?: string };
    ip?: string;
  }): Promise<string> {
    return Promise.resolve(request.user?.id ?? request.ip ?? 'unknown');
  }

  protected getErrorMessage(): Promise<string> {
    return Promise.resolve('Bạn thao tác quá nhanh. Vui lòng thử lại sau.');
  }
}
