import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { ZaloGraphService } from './zalo-graph.service';
import { ZaloOAuthController } from './zalo-oauth.controller';
import { ZaloOAuthCron } from './zalo-oauth.cron';
import { ZaloOAuthService } from './zalo-oauth.service';

@Module({
  imports: [HttpModule],
  controllers: [ZaloOAuthController],
  providers: [
    ZaloOAuthService,
    ZaloGraphService,
    TokenEncryptionService,
    ZaloOAuthCron,
  ],
  exports: [ZaloOAuthService],
})
export class ZaloOAuthModule {}
