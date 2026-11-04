import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

/**
 * A conversation changed: new activity, read state, settings, pin, or group
 * metadata. Which identifiers are present depends on what changed, so
 * consumers should treat every field but `userId` as optional.
 */
export interface ZaloConversationUpdatedData {
  userId: string;
  accountId?: string;
  conversationId?: string;
  threadId?: string;
  threadType?: string;
}

@Injectable()
export class ZaloConversationUpdatedWebhookEvent extends WebhookEvent<ZaloConversationUpdatedData> {
  protected readonly eventName = 'zalo.conversation.updated';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
