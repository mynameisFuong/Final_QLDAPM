import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface YouTubeCommentRepliedData {
  channelId: string;
  videoId: string;
  parentCommentId: string;
  replyId: string;
  text: string;
  url: string;
}

@Injectable()
export class YouTubeCommentRepliedWebhookEvent extends WebhookEvent<YouTubeCommentRepliedData> {
  protected readonly eventName = 'youtube.comment.replied';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
