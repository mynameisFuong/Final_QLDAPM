import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface FacebookMessageReceivedData {
  pageId: string;
  senderId: string;
  conversationId: string;
  messageId: string;
  text?: string;
}

@Injectable()
export class FacebookMessageReceivedWebhookEvent extends WebhookEvent<FacebookMessageReceivedData> {
  protected readonly eventName = 'facebook.message.received';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
