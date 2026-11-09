import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { CrmAccessModule } from '../crm/crm-access.module';
import { FacebookModule } from '../facebook/facebook.module';
import { FbGraphModule } from '../fb-graph/fb-graph.module';
import { InboxModule } from '../inbox/inbox.module';
import { FbTokenController } from './fb-token.controller';
import { FbTokenCron } from './fb-token.cron';
import { FbTokenService } from './fb-token.service';

@Module({
  imports: [FbGraphModule, FacebookModule, InboxModule, CrmAccessModule],
  controllers: [FbTokenController],
  providers: [FbTokenService, FbTokenCron, TokenEncryptionService],
  exports: [FbTokenService],
})
export class FbTokenModule {}
