import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { TikTokApiService } from './tiktok-api.service';
import { TikTokQueryService } from './tiktok-query.service';
import { TikTokSyncService } from './tiktok-sync.service';
import { TikTokController } from './tiktok.controller';
import { TikTokCron } from './tiktok.cron';
import { TikTokCommentsService } from './tiktok-comments.service';
import { TikTokBusinessApiService } from './tiktok-business-api.service';
import { TikTokBusinessCommentsService } from './tiktok-business-comments.service';
import { TikTokPublishingApiService } from './tiktok-publishing-api.service';
import { TikTokPublishingService } from './tiktok-publishing.service';
import { TikTokAccessService } from './tiktok-access.service';
import { TikTokPublicCommentsRunner } from './tiktok-public-comments-runner.service';
import { TikTokPublicCommentsService } from './tiktok-public-comments.service';
import { TikTokPublicChannelRunner } from './tiktok-public-channel-runner.service';
import { TikTokPublicChannelService } from './tiktok-public-channel.service';
import { TikTokSessionTokenService } from './tiktok-session-token.service';
import { TikTokManualTokenService } from './tiktok-manual-token.service';

@Module({
  imports: [HttpModule],
  controllers: [TikTokController],
  providers: [
    TikTokApiService,
    TikTokQueryService,
    TikTokSyncService,
    TikTokCron,
    TikTokCommentsService,
    TikTokBusinessApiService,
    TikTokBusinessCommentsService,
    TikTokPublishingApiService,
    TikTokPublishingService,
    TikTokAccessService,
    TikTokPublicCommentsRunner,
    TikTokPublicCommentsService,
    TikTokPublicChannelRunner,
    TikTokPublicChannelService,
    TikTokSessionTokenService,
    TikTokManualTokenService,
    TokenEncryptionService,
  ],
  exports: [TikTokQueryService, TikTokSyncService],
})
export class TikTokModule {}
