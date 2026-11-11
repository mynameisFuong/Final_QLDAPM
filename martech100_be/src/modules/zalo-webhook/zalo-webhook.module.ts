import { Module } from '@nestjs/common';
import { WebhookAppsModule } from '../webhook-apps/webhook-apps.module';
import { ZaloBulkModule } from '../zalo-bulk/zalo-bulk.module';
import { ZaloInboxModule } from '../zalo-inbox/zalo-inbox.module';
import { ZaloBulkWebhookService } from './zalo-bulk-webhook.service';
import { ZaloWebhookService } from './zalo-webhook.service';

/// Bridges Zalo activity — inbox events and bulk-campaign progress — to the
/// generic outbound webhook delivery in WebhookAppsModule. Separate from the
/// Zalo modules so they keep working, and keep no knowledge of webhooks, if
/// this is ever removed.
@Module({
  imports: [ZaloInboxModule, ZaloBulkModule, WebhookAppsModule],
  providers: [ZaloWebhookService, ZaloBulkWebhookService],
})
export class ZaloWebhookModule {}
