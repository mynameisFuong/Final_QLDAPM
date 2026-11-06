import { Module } from '@nestjs/common';
import { FacebookModule } from '../facebook/facebook.module';
import { FbTokenModule } from '../fb-token/fb-token.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  imports: [FacebookModule, FbTokenModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
