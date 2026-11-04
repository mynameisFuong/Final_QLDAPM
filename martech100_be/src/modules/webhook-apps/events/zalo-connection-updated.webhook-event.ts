import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface ZaloConnectionUpdatedData {
  userId: string;
  accountId?: string;
  connectionId?: string;
  /** A `ZaloPersonalConnectionStatus`, e.g. CONNECTED / RECONNECTING / ERROR. */
  status: string;
  /**
   * Whether the nick accepts work at this status. `RECONNECTING` is usable:
   * a relogin is in flight and resolves on its own, so a consumer must not
   * treat that status as an outage or an error. See
   * `src/modules/zalo-personal/zalo-connection-status.ts`.
   */
  usable: boolean;
  updatedAt?: string;
}

@Injectable()
export class ZaloConnectionUpdatedWebhookEvent extends WebhookEvent<ZaloConnectionUpdatedData> {
  protected readonly eventName = 'zalo.connection.updated';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
