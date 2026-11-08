import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { PageAction, PagePermissionService } from './page-permission.service';
import { I18nContext } from 'nestjs-i18n';

@Injectable()
export class FacebookTokenService {
  private readonly legacyFallbackEnabled: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly pagePermissionService: PagePermissionService,
    private readonly encryption: TokenEncryptionService,
  ) {
    this.legacyFallbackEnabled =
      this.configService.get<boolean>('facebook.legacyTokenFallbackEnabled') ??
      false;
  }

  encrypt(token: string): string {
    return this.encryption.encrypt(token);
  }

  decrypt(ciphertext: string): string {
    return this.encryption.decrypt(ciphertext);
  }

  async getFacebookUserToken(
    userId: string,
    connectionId: string,
  ): Promise<string> {
    const connection = await this.prisma.facebookConnection.findFirst({
      where: { id: connectionId, userId, status: 'ACTIVE' },
    });
    if (
      !connection ||
      (connection.expiresAt && connection.expiresAt <= new Date())
    ) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('facebook.connectionUnavailable'),
      );
    }
    return this.decrypt(connection.accessTokenEncrypted);
  }

  async resolvePageTokenForAction(
    userId: string,
    pageId: string,
    action: PageAction,
  ): Promise<string> {
    await this.pagePermissionService.assertAllowed(userId, pageId, action);

    const token = await this.findOAuthPageToken(userId, pageId);
    if (token) return token;

    throw new ServiceUnavailableException(
      'No usable Facebook Page credential is available',
    );
  }

  async resolveCompatiblePageTokenForAction(
    userId: string,
    pageId: string,
    action: PageAction,
  ): Promise<string> {
    await this.pagePermissionService.assertAllowed(userId, pageId, action);

    const oauthToken = await this.findOAuthPageToken(userId, pageId);
    if (oauthToken) return oauthToken;

    if (!this.legacyFallbackEnabled) {
      throw new ServiceUnavailableException(
        'No usable Facebook Page credential is available',
      );
    }

    const page = await this.prisma.facebookPageResource.findUnique({
      where: { id: pageId },
      select: { facebookPageId: true },
    });
    const legacyPage = page
      ? await this.prisma.facebookPage.findUnique({
          where: { pageId: page.facebookPageId },
          select: { pageAccessToken: true },
        })
      : null;
    if (legacyPage?.pageAccessToken) {
      return this.decryptLegacyCredential(legacyPage.pageAccessToken);
    }
    const legacyToken = this.configService.get<string>(
      'facebook.legacyGraphApiToken',
    );
    if (legacyToken) return legacyToken;

    throw new ServiceUnavailableException(
      'No usable Facebook Page credential is available',
    );
  }

  decryptLegacyCredential(value: string): string {
    return this.encryption.decrypt(value);
  }

  private async findOAuthPageToken(
    userId: string,
    pageId: string,
  ): Promise<string | null> {
    const pageConnection =
      await this.prisma.facebookPageAccessConnection.findFirst({
        where: {
          pageId,
          pageTokenEncrypted: { not: null },
          status: 'ACTIVE',
          connection: {
            userId,
            status: 'ACTIVE',
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          OR: [
            { tokenExpiresAt: null },
            { tokenExpiresAt: { gt: new Date() } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
      });
    if (pageConnection?.pageTokenEncrypted) {
      return this.decrypt(pageConnection.pageTokenEncrypted);
    }
    return null;
  }
}
