import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { WebhookAppsController } from './webhook-apps.controller';
import { WebhookAppsService } from './webhook-apps.service';
import { WebhookScopeService } from './webhook-scope.service';
import { FacebookPostPublishedWebhookEvent } from './events/facebook-post-published.webhook-event';
import { FacebookMessageSentWebhookEvent } from './events/facebook-message-sent.webhook-event';
import { FacebookMessageReceivedWebhookEvent } from './events/facebook-message-received.webhook-event';
import { ZaloMessageReceivedWebhookEvent } from './events/zalo-message-received.webhook-event';
import { ZaloMessageSentWebhookEvent } from './events/zalo-message-sent.webhook-event';
import { ZaloMessageRecalledWebhookEvent } from './events/zalo-message-recalled.webhook-event';
import { ZaloReactionUpdatedWebhookEvent } from './events/zalo-reaction-updated.webhook-event';
import { ZaloConversationUpdatedWebhookEvent } from './events/zalo-conversation-updated.webhook-event';
import { ZaloConnectionUpdatedWebhookEvent } from './events/zalo-connection-updated.webhook-event';
import { YouTubeVideoUploadedWebhookEvent } from './events/youtube-video-uploaded.webhook-event';
import { YouTubeVideoDiscoveredWebhookEvent } from './events/youtube-video-discovered.webhook-event';
import { YouTubeCommentReceivedWebhookEvent } from './events/youtube-comment-received.webhook-event';
import { YouTubeChannelConnectedWebhookEvent } from './events/youtube-channel-connected.webhook-event';
import { YouTubeChannelDisconnectedWebhookEvent } from './events/youtube-channel-disconnected.webhook-event';
import { YouTubeCommentRepliedWebhookEvent } from './events/youtube-comment-replied.webhook-event';
import { YouTubeChannelSyncedWebhookEvent } from './events/youtube-channel-synced.webhook-event';
import {
  ZaloBulkCampaignCancelledWebhookEvent,
  ZaloBulkCampaignCompletedWebhookEvent,
  ZaloBulkCampaignPausedWebhookEvent,
  ZaloBulkCampaignStartedWebhookEvent,
  ZaloBulkMessageFailedWebhookEvent,
  ZaloBulkMessageSentWebhookEvent,
  ZaloBulkRecipientFinishedWebhookEvent,
} from './events/zalo-bulk.webhook-events';

const ZALO_EVENTS = [
  ZaloMessageReceivedWebhookEvent,
  ZaloMessageSentWebhookEvent,
  ZaloMessageRecalledWebhookEvent,
  ZaloReactionUpdatedWebhookEvent,
  ZaloConversationUpdatedWebhookEvent,
  ZaloConnectionUpdatedWebhookEvent,
  ZaloBulkCampaignStartedWebhookEvent,
  ZaloBulkCampaignPausedWebhookEvent,
  ZaloBulkCampaignCompletedWebhookEvent,
  ZaloBulkCampaignCancelledWebhookEvent,
  ZaloBulkRecipientFinishedWebhookEvent,
  ZaloBulkMessageSentWebhookEvent,
  ZaloBulkMessageFailedWebhookEvent,
];

// HttpModule is here so any WebhookEvent subclass (see webhook-event.base.ts)
// declared as a provider of this module can inject HttpService for delivery.
@Module({
  imports: [HttpModule],
  controllers: [WebhookAppsController],
  providers: [
    WebhookAppsService,
    WebhookScopeService,
    FacebookPostPublishedWebhookEvent,
    FacebookMessageSentWebhookEvent,
    FacebookMessageReceivedWebhookEvent,
    ...ZALO_EVENTS,
    YouTubeVideoUploadedWebhookEvent,
    YouTubeVideoDiscoveredWebhookEvent,
    YouTubeCommentReceivedWebhookEvent,
    YouTubeChannelConnectedWebhookEvent,
    YouTubeChannelDisconnectedWebhookEvent,
    YouTubeCommentRepliedWebhookEvent,
    YouTubeChannelSyncedWebhookEvent,
  ],
  exports: [
    FacebookPostPublishedWebhookEvent,
    FacebookMessageSentWebhookEvent,
    FacebookMessageReceivedWebhookEvent,
    ...ZALO_EVENTS,
    YouTubeVideoUploadedWebhookEvent,
    YouTubeVideoDiscoveredWebhookEvent,
    YouTubeCommentReceivedWebhookEvent,
    YouTubeChannelConnectedWebhookEvent,
    YouTubeChannelDisconnectedWebhookEvent,
    YouTubeCommentRepliedWebhookEvent,
    YouTubeChannelSyncedWebhookEvent,
  ],
})
export class WebhookAppsModule {}
