import { Module } from '@nestjs/common';
import { CrmAccessService } from './crm-access.service';

@Module({ providers: [CrmAccessService], exports: [CrmAccessService] })
export class CrmAccessModule {}
