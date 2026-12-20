import { Module } from '@nestjs/common';
import { CrmAccessModule } from '../crm/crm-access.module';
import { InboxModule } from '../inbox/inbox.module';
import { ZaloInboxModule } from '../zalo-inbox/zalo-inbox.module';
import { UnifiedInboxController } from './unified-inbox.controller';
import { UnifiedInboxService } from './unified-inbox.service';

@Module({
  imports: [CrmAccessModule, InboxModule, ZaloInboxModule],
  controllers: [UnifiedInboxController],
  providers: [UnifiedInboxService],
})
export class UnifiedInboxModule {}
