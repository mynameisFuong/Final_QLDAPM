import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../../prisma/prisma.service';
import { WebhookEvent } from '../webhook-event.base';

/**
 * Payload shared by every bulk-campaign event: the campaign envelope, plus
 * whatever the recorded `ZaloBulkEvent.data` carried for that kind. The extra
 * fields are documented per event class below rather than typed here, because
 * they come straight from a stored JSON column.
 */
export interface ZaloBulkEventData {
  /** Owner of the campaign. */
  userId: string;
  campaignId: string;
  campaignName: string;
  /** The Zalo nick the campaign sends from. */
  accountId: string;
  /** When the campaign event was recorded. */
  occurredAt: string;
  [key: string]: unknown;
}

// One class per event name: delivery keys off `eventName`, so each subscribable
// name needs its own provider. They are grouped in this file because they share
// one payload type and one producer.

@Injectable()
export class ZaloBulkCampaignStartedWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.campaign.started';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

/** Also carries `reason`: why the run stopped, e.g. a provider rate limit. */
@Injectable()
export class ZaloBulkCampaignPausedWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.campaign.paused';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

@Injectable()
export class ZaloBulkCampaignCompletedWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.campaign.completed';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

@Injectable()
export class ZaloBulkCampaignCancelledWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.campaign.cancelled';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

/**
 * One spreadsheet row reached its final state. Also carries `recipientId`,
 * `rowNumber`, `status`, and on a failure `errorCode` / `providerCode` /
 * `errorDetail`.
 */
@Injectable()
export class ZaloBulkRecipientFinishedWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.recipient.finished';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

/**
 * Also carries `messageId`, `recipientId`, `rowNumber`, `position`,
 * `sourceColumn`, `providerMessageId` and any `warning` Zalo returned.
 */
@Injectable()
export class ZaloBulkMessageSentWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.message.sent';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}

/**
 * A message did not go out, or its outcome could not be confirmed after a
 * restart (`status: "UNKNOWN"`). Also carries `messageId`, `recipientId`,
 * `rowNumber`, `position`, `sourceColumn`, `errorCode`, `providerCode`,
 * `errorDetail` and `safeToRetry`.
 */
@Injectable()
export class ZaloBulkMessageFailedWebhookEvent extends WebhookEvent<ZaloBulkEventData> {
  protected readonly eventName = 'zalo.bulk.message.failed';

  constructor(prisma: PrismaService, http: HttpService) {
    super(prisma, http);
  }
}
