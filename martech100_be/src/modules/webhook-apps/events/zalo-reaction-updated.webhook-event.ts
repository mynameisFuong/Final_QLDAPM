import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface ZaloReactionUpdatedData {
  userId: string;
  conversationId: string;
  messageId: string;
  senderId: string;
  /** Empty string means the reaction was removed. */
  icon: string;
}

@Injectable()
export class ZaloReactionUpdatedWebhookEvent extends WebhookEvent<ZaloReactionUpdatedData> {
  protected readonly eventName = 'zalo.reaction.updated';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
