import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { TagsController } from './tags.controller';
import { TagsService } from './tags.service';
import { CrmAccessModule } from './crm-access.module';
import { CrmSourceService } from './crm-source.service';
import { ProfilesService } from './profiles.service';
import { ProfilesController } from './profiles.controller';
import { InboxModule } from '../inbox/inbox.module';
import { ZaloInboxModule } from '../zalo-inbox/zalo-inbox.module';
import { CrmSyncService } from './crm-sync.service';
import { EmployeePerformanceController } from './employee-performance.controller';
import { EmployeePerformanceService } from './employee-performance.service';

@Module({
  imports: [CrmAccessModule, InboxModule, ZaloInboxModule],
  controllers: [
    CustomersController,
    TagsController,
    ProfilesController,
    EmployeePerformanceController,
  ],
  providers: [
    CustomersService,
    TagsService,
    CrmSourceService,
    ProfilesService,
    CrmSyncService,
    EmployeePerformanceService,
  ],
})
export class CrmModule {}
