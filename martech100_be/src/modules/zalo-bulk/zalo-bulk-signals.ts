import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

@Injectable()
export class ZaloBulkSignals {
  private readonly changed = new Subject<string>();
  private readonly woken = new Subject<void>();
  readonly changes$ = this.changed.asObservable();
  readonly wake$ = this.woken.asObservable();

  publish(campaignId: string) {
    this.changed.next(campaignId);
  }

  wake() {
    this.woken.next();
  }
}
