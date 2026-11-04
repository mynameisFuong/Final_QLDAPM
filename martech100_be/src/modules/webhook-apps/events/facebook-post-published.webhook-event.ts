import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

export interface FacebookPostPublishedData {
  pageId: string;
  facebookPageId: string;
  postId: string;
  message?: string;
}

@Injectable()
export class FacebookPostPublishedWebhookEvent extends WebhookEvent<FacebookPostPublishedData> {
  protected readonly eventName = 'facebook.post.published';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
