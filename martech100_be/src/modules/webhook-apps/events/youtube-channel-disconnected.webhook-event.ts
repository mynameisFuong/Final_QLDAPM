import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeChannelDisconnectedData {
  channelId: string;
}

@Injectable()
export class YouTubeChannelDisconnectedWebhookEvent extends WebhookEvent<YouTubeChannelDisconnectedData> {
  protected readonly eventName = 'youtube.channel.disconnected';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
