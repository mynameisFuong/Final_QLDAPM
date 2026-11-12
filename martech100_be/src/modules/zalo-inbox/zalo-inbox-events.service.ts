import { Injectable } from '@nestjs/common';
import { Observable, Subject, filter } from 'rxjs';

export type ZaloInboxEventType =
  | 'message:new'
  | 'message:update'
  | 'reaction'
  | 'undo'
  | 'conversation:update'
  | 'message:status'
  | 'connection:update'
  | 'sync:status';

export interface ZaloInboxEvent {
  userId: string;
  type: ZaloInboxEventType;
  data: Record<string, unknown>;
}

/** In-process event fan-out for the authenticated Zalo SSE endpoint. */
@Injectable()
export class ZaloInboxEventsService {
  private readonly events$ = new Subject<ZaloInboxEvent>();

  /** Internal backend consumers only; public SSE continues to use streamFor. */
  readonly changes = this.events$.asObservable();

  streamFor(userId: string): Observable<ZaloInboxEvent> {
    return this.events$.pipe(filter((event) => event.userId === userId));
  }

  emit(
    userId: string,
    type: ZaloInboxEventType,
    data: Record<string, unknown>,
  ): void {
    this.events$.next({ userId, type, data });
  }
}
