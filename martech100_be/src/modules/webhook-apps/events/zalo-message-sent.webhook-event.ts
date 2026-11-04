import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface ZaloMessageSentData {
  /** Owner of the Zalo nick that sent the message. */
  userId: string;
  accountId: string;
  conversationId: string;
  threadId: string;
  threadType: string;
  messageId: string;
  sentAt: string;
}

@Injectable()
export class ZaloMessageSentWebhookEvent extends WebhookEvent<ZaloMessageSentData> {
  protected readonly eventName = 'zalo.message.sent';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
