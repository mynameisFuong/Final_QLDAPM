import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeChannelSyncedData {
  channelId: string;
  synced: number;
  unavailable: number;
  backfillComplete: boolean;
}

@Injectable()
export class YouTubeChannelSyncedWebhookEvent extends WebhookEvent<YouTubeChannelSyncedData> {
  protected readonly eventName = 'youtube.channel.synced';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
