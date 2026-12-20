import { FacebookSendAttemptService } from './facebook-send-attempt.service';
import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { FbGraphModule } from '../fb-graph/fb-graph.module';
import { InboxController } from './inbox.controller';
import { InboxCron } from './inbox.cron';
import { InboxWebhookController } from './inbox-webhook.controller';
import { InboxAttachmentStorageService } from './inbox-attachment-storage.service';
import { InboxEventsService } from './inbox-events.service';
import { InboxQueryService } from './inbox-query.service';
import { InboxSyncService } from './inbox-sync.service';
import { CrmAccessModule } from '../crm/crm-access.module';
import { EmployeePerformanceRecordingModule } from '../crm/employee-performance-recording.module';
import { WebhookAppsModule } from '../webhook-apps/webhook-apps.module';

@Module({
  imports: [
    FbGraphModule,
    CrmAccessModule,
    EmployeePerformanceRecordingModule,
    WebhookAppsModule,
  ],
  controllers: [InboxController, InboxWebhookController],
  providers: [
    FacebookSendAttemptService,
    InboxQueryService,
    InboxSyncService,
    InboxEventsService,
    InboxAttachmentStorageService,
    InboxCron,
    TokenEncryptionService,
  ],
  exports: [InboxSyncService, InboxQueryService, InboxEventsService],
})
export class InboxModule {}
