import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface ZaloMessageRecalledData {
  userId: string;
  /** Absent when the peer recalled a message in a thread we only know by threadId. */
  conversationId?: string;
  threadId: string;
  messageId: string;
  undoneAt: string;
}

@Injectable()
export class ZaloMessageRecalledWebhookEvent extends WebhookEvent<ZaloMessageRecalledData> {
  protected readonly eventName = 'zalo.message.recalled';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
