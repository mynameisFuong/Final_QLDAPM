import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface FacebookMessageSentData {
  pageId: string;
  recipientId: string;
  messageId: string;
  text?: string;
}

@Injectable()
export class FacebookMessageSentWebhookEvent extends WebhookEvent<FacebookMessageSentData> {
  protected readonly eventName = 'facebook.message.sent';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
