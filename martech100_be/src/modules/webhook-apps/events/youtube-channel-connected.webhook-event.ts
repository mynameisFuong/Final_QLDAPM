import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeChannelConnectedData {
  channelId: string;
  title: string;
}

@Injectable()
export class YouTubeChannelConnectedWebhookEvent extends WebhookEvent<YouTubeChannelConnectedData> {
  protected readonly eventName = 'youtube.channel.connected';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
