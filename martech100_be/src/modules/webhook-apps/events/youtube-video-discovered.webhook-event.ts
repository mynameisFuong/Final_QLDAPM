import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeVideoDiscoveredData {
  channelId: string;
  videoId: string;
  title: string;
  publishedAt: string | null;
  url: string;
}

@Injectable()
export class YouTubeVideoDiscoveredWebhookEvent extends WebhookEvent<YouTubeVideoDiscoveredData> {
  protected readonly eventName = 'youtube.video.discovered';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
