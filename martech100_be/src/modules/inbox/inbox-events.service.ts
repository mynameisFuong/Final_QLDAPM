import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export interface InboxChangedEvent {
  conversationId: string;
}

/**
 * In-process pub/sub so `GET /inbox/stream` (SSE) can push the moment a
 * message is persisted — by the webhook or by an operator's own reply —
 * instead of the frontend having to poll `GET /inbox/conversations`.
 */
@Injectable()
export class InboxEventsService {
  private readonly changes$ = new Subject<InboxChangedEvent>();

  readonly stream = this.changes$.asObservable();

  emitConversationChanged(conversationId: string): void {
    this.changes$.next({ conversationId });
  }
}
