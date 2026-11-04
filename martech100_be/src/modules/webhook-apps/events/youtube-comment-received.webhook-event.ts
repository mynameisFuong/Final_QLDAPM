import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeCommentReceivedData {
  channelId: string;
  videoId: string;
  commentId: string;
  authorDisplayName: string | null;
  text: string | null;
  publishedAt: string | null;
  url: string;
}

@Injectable()
export class YouTubeCommentReceivedWebhookEvent extends WebhookEvent<YouTubeCommentReceivedData> {
  protected readonly eventName = 'youtube.comment.received';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
