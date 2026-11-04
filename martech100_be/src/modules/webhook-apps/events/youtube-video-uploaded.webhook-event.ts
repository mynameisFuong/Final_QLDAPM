import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeVideoUploadedData {
  channelId: string;
  videoId: string;
  title: string;
  privacyStatus: string;
  url: string;
}

@Injectable()
export class YouTubeVideoUploadedWebhookEvent extends WebhookEvent<YouTubeVideoUploadedData> {
  protected readonly eventName = 'youtube.video.uploaded';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
