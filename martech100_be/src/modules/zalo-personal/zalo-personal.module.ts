import { Module } from '@nestjs/common';
import { ZaloGroupMembersService } from './zalo-group-members.service';
import { ZaloCustomerIdentityResolver } from './zalo-customer-identity.resolver';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import {
  UnconfiguredZaloPersonalConnector,
  ZALO_PERSONAL_CONNECTOR,
} from './zalo-personal.connector';
import { ZaloPersonalController } from './zalo-personal.controller';
import { ZaloPersonalConnectionManager } from './zalo-personal-connection.manager';
import { ZaloPersonalService } from './zalo-personal.service';
import { ZaloPersonalThrottlerGuard } from './zalo-personal-throttler.guard';
import { DefaultZcaJsClientFactory } from './zca-js-client.factory';
import { ZcaJsZaloPersonalConnector } from './zca-js-zalo-personal.connector';
import { ZaloFriendsController } from './zalo-friends.controller';
import { ZaloFriendsService } from './zalo-friends.service';
import { ZaloJournalController } from './zalo-journal.controller';
import {
  JOURNAL_PROVIDER,
  UnsupportedJournalProvider,
} from './zalo-journal.provider';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      { name: 'zalo-personal-friend-sync', ttl: 60000, limit: 3 },
      {
        name: 'zalo-personal-connect',
        ttl: 60_000,
        limit: 5,
      },
      {
        name: 'zalo-personal-search',
        ttl: 60_000,
        limit: 10,
      },
      {
        name: 'zalo-personal-profile',
        ttl: 60_000,
        limit: 30,
      },
      {
        name: 'zalo-personal-friend-request',
        ttl: 60_000,
        limit: 3,
      },
    ]),
  ],
  controllers: [
    ZaloPersonalController,
    ZaloFriendsController,
    ZaloJournalController,
  ],
  providers: [
    ZaloGroupMembersService,
    ZaloCustomerIdentityResolver,
    ZaloFriendsService,
    ZaloPersonalThrottlerGuard,
    { provide: JOURNAL_PROVIDER, useClass: UnsupportedJournalProvider },
    ZaloPersonalService,
    TokenEncryptionService,
    DefaultZcaJsClientFactory,
    ZaloPersonalConnectionManager,
    {
      provide: ZALO_PERSONAL_CONNECTOR,
      inject: [ConfigService, ZaloPersonalConnectionManager],
      useFactory: (
        config: ConfigService,
        manager: ZaloPersonalConnectionManager,
      ) =>
        config.get<boolean>('zaloPersonal.connectorEnabled')
          ? new ZcaJsZaloPersonalConnector(manager)
          : new UnconfiguredZaloPersonalConnector(),
    },
  ],
  exports: [
    ZaloGroupMembersService,
    ZaloCustomerIdentityResolver,
    ZaloPersonalService,
    ZaloPersonalConnectionManager,
    ZALO_PERSONAL_CONNECTOR,
  ],
})
export class ZaloPersonalModule {}
