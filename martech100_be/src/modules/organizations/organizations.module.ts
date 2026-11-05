import { Module } from '@nestjs/common';
import { FacebookModule } from '../facebook/facebook.module';
import { ZaloInboxModule } from '../zalo-inbox/zalo-inbox.module';
import { ZaloPersonalModule } from '../zalo-personal/zalo-personal.module';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';

@Module({
  imports: [FacebookModule, ZaloPersonalModule, ZaloInboxModule],
  controllers: [OrganizationsController],
  providers: [OrganizationsService],
})
export class OrganizationsModule {}
