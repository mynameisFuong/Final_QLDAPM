import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { CrmAccessModule } from '../crm/crm-access.module';
import { FbGraphModule } from '../fb-graph/fb-graph.module';
import { InboxModule } from '../inbox/inbox.module';
import { WebhookAppsModule } from '../webhook-apps/webhook-apps.module';
import { AdminPageAccessController } from './admin-page-access.controller';
import { FacebookController } from './facebook.controller';
import { FacebookOAuthService } from './facebook-oauth.service';
import { FacebookPagePostService } from './facebook-page-post.service';
import { FacebookService } from './facebook.service';
import { FacebookTokenService } from './facebook-token.service';
import { MePagesController } from './me-pages.controller';
import { PageAccessService } from './page-access.service';
import { PagePermissionService } from './page-permission.service';

@Module({
  imports: [FbGraphModule, InboxModule, CrmAccessModule, WebhookAppsModule],
  controllers: [
    FacebookController,
    AdminPageAccessController,
    MePagesController,
  ],
  providers: [
    FacebookService,
    FacebookOAuthService,
    FacebookPagePostService,
    FacebookTokenService,
    PageAccessService,
    PagePermissionService,
    TokenEncryptionService,
  ],
  exports: [
    FacebookService,
    FacebookOAuthService,
    FacebookTokenService,
    PagePermissionService,
    TokenEncryptionService,
  ],
})
export class FacebookModule {}
