import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface ZaloMessageReceivedData {
  /** Owner of the Zalo nick the message arrived on. */
  userId: string;
  accountId: string;
  conversationId: string;
  threadId: string;
  threadType: string;
  messageId: string;
  sentAt: string;
  receivedAt?: string;
}

@Injectable()
export class ZaloMessageReceivedWebhookEvent extends WebhookEvent<ZaloMessageReceivedData> {
  protected readonly eventName = 'zalo.message.received';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
