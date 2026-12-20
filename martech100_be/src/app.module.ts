import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { join } from 'path';
import {
  AcceptLanguageResolver,
  HeaderResolver,
  I18nModule,
  QueryResolver,
} from 'nestjs-i18n';
import configuration from './config/configuration';
import { validate } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { MailModule } from './modules/mail/mail.module';
import { UsersModule } from './modules/users/users.module';
import { FbGraphModule } from './modules/fb-graph/fb-graph.module';
import { FbTokenModule } from './modules/fb-token/fb-token.module';
import { CrmModule } from './modules/crm/crm.module';
import { FacebookModule } from './modules/facebook/facebook.module';
import { SettingsModule } from './modules/settings/settings.module';
import { InsightsModule } from './modules/insights/insights.module';
import { InboxModule } from './modules/inbox/inbox.module';
import { ZaloPersonalModule } from './modules/zalo-personal/zalo-personal.module';
import { ZaloInboxModule } from './modules/zalo-inbox/zalo-inbox.module';
import { ZaloOAuthModule } from './modules/zalo-oauth/zalo-oauth.module';
import { AiModule } from './modules/ai/ai.module';
import { ActivityLogModule } from './modules/activity-log/activity-log.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UnifiedInboxModule } from './modules/inbox-unified/unified-inbox.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { TikTokModule } from './modules/tiktok/tiktok.module';
import { YouTubeModule } from './modules/youtube/youtube.module';
import { HealthModule } from './modules/health/health.module';
import { WebhookAppsModule } from './modules/webhook-apps/webhook-apps.module';
import { AppController } from './app.controller';
import { ZaloBulkModule } from './modules/zalo-bulk/zalo-bulk.module';
import { ZaloWebhookModule } from './modules/zalo-webhook/zalo-webhook.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        join(__dirname, '..', '..', '.env'),
        join(__dirname, '..', '.env'),
        '.env',
      ],
      load: [configuration],
      validate,
      // .env composes the redirect and CORS URLs out of ${PORT} / ${FE_PORT};
      // without this they stay literal and every OAuth redirect_uri is
      // rejected by the provider.
      expandVariables: true,
    }),
    // `vi` is supported but `en` stays the default/fallback: every message
    // in this codebase was written in English (VI copy that crept in as
    // the literal string in some newer modules is preserved verbatim as
    // the `en` value too, so untranslated clients see no behavior change).
    I18nModule.forRoot({
      fallbackLanguage: 'en',
      loaderOptions: {
        path: join(__dirname, '/i18n/'),
        watch: true,
      },
      resolvers: [
        { use: QueryResolver, options: ['lang'] },
        AcceptLanguageResolver,
        new HeaderResolver(['x-lang']),
      ],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    MailModule,
    HealthModule,
    AuthModule,
    UsersModule,
    FbGraphModule,
    FbTokenModule,
    CrmModule,
    FacebookModule,
    SettingsModule,
    InsightsModule,
    InboxModule,
    ZaloPersonalModule,
    ZaloInboxModule,
    ZaloBulkModule,
    ZaloOAuthModule,
    AiModule,
    ActivityLogModule,
    NotificationsModule,
    UnifiedInboxModule,
    OrganizationsModule,
    TikTokModule,
    YouTubeModule,
    WebhookAppsModule,
    ZaloWebhookModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
