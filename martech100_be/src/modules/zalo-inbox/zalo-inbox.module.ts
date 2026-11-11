import { Module } from '@nestjs/common';
import { ZaloComposerController } from './zalo-composer.controller';
import { ZaloComposerService } from './zalo-composer.service';
import { ZaloFileService } from './zalo-file.service';
import { EmployeePerformanceRecordingModule } from '../crm/employee-performance-recording.module';
import { ZaloCollaborationService } from './zalo-collaboration.service';
import { ZaloCollaborationController } from './zalo-collaboration.controller';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { ZaloInboxStateController } from './zalo-inbox-state.controller';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloMessagePinsService } from './zalo-message-pins.service';
import { ZaloPersonalModule } from '../zalo-personal/zalo-personal.module';
import { ZaloDashboardService } from './zalo-dashboard.service';
import { ZaloInboxController } from './zalo-inbox.controller';
import { ZaloInboxConversationService } from './zalo-inbox-conversation.service';
import { ZaloInboxCron } from './zalo-inbox.cron';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import { ZaloInboxQueryService } from './zalo-inbox-query.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import { ZaloTagsController } from './zalo-tags.controller';
import { ZaloTagsService } from './zalo-tags.service';
import { ZaloGlobalSearchService } from './zalo-global-search.service';
import { ZaloGroupManagementService } from './zalo-group-management.service';
import { ZaloGroupManagementController } from './zalo-group-management.controller';

@Module({
  imports: [ZaloPersonalModule, EmployeePerformanceRecordingModule],
  controllers: [
    ZaloComposerController,
    ZaloCollaborationController,
    ZaloInboxStateController,
    ZaloInboxController,
    ZaloTagsController,
    ZaloGroupManagementController,
  ],
  providers: [
    ZaloComposerService,
    ZaloFileService,
    ZaloCollaborationService,
    ZaloInboxStateService,
    ZaloInboxActionsService,
    ZaloMessagePinsService,
    ZaloInboxQueryService,
    ZaloInboxConversationService,
    ZaloInboxSyncService,
    ZaloInboxEventsService,
    ZaloInboxCron,
    ZaloTagsService,
    ZaloDashboardService,
    ZaloGlobalSearchService,
    ZaloGroupManagementService,
  ],
  exports: [
    ZaloInboxQueryService,
    ZaloDashboardService,
    ZaloInboxSyncService,
    ZaloTagsService,
    ZaloInboxEventsService,
  ],
})
export class ZaloInboxModule {}
