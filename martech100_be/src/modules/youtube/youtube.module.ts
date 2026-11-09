import { Module } from '@nestjs/common';
import { YouTubeController } from './youtube.controller';
import { YouTubeService } from './youtube.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { YouTubeUploadService } from './youtube-upload.service';
import { YouTubeAnalyticsService } from './youtube-analytics.service';
import { YouTubeCommentsService } from './youtube-comments.service';
import { WebhookAppsModule } from '../webhook-apps/webhook-apps.module';

@Module({
  imports: [WebhookAppsModule],
  controllers: [YouTubeController],
  providers: [
    YouTubeService,
    YouTubeOAuthService,
    YouTubeUploadService,
    YouTubeAnalyticsService,
    YouTubeCommentsService,
    TokenEncryptionService,
  ],
})
export class YouTubeModule {}
