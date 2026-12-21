import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { ZaloGraphApiException } from './zalo-graph.exceptions';
import { ZaloGraphService } from './zalo-graph.service';
import { I18nContext } from 'nestjs-i18n';

export class ZaloOAuthStateInvalidException extends UnauthorizedException {
  constructor() {
    super('Zalo OAuth state is invalid');
  }
}

@Injectable()
export class ZaloOAuthService {
  private readonly logger = new Logger(ZaloOAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly graph: ZaloGraphService,
    private readonly tokens: TokenEncryptionService,
  ) {}

  /**
   * Whether this deployment has Zalo app credentials at all. The official
   * integration needs an app registered at developers.zalo.me, which a given
   * environment may simply not have — reported so the UI can say "not
   * configured" instead of offering a button that 500s.
   */
  isConfigured(): boolean {
    return Boolean(
      this.configService.get<string>('zalo.appId') &&
      this.configService.get<string>('zalo.appSecret') &&
      this.configService.get<string>('zalo.redirectUri'),
    );
  }

  async createAuthorizationUrl(userId: string): Promise<string> {
    if (!this.isConfigured()) {
      throw new NotImplementedException('Zalo OAuth is not configured');
    }
    await this.assertUserExists(userId);
    // A local test may share the registered callback with the hosted app.
    const nonce = randomBytes(32).toString('base64url');
    const relayKey = process.env.ZALO_LOCAL_RELAY_KEY;
    const state = relayKey
      ? nonce + createHmac('sha256', relayKey).update(nonce).digest('base64url')
      : nonce;
    const stateHash = this.hashState(state);
    // 32 random bytes -> 43-char base64url string, matching Zalo's required
    // code_verifier length/charset (see docs linked above).
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const ttlSeconds = this.configService.getOrThrow<number>(
      'zalo.oauthStateTtlSeconds',
    );
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await this.prisma.$transaction([
      this.prisma.zaloOAuthState.deleteMany({
        where: { userId, expiresAt: { lte: new Date() } },
      }),
      this.prisma.zaloOAuthState.create({
        data: { userId, state: stateHash, codeVerifier, expiresAt },
      }),
    ]);

    const url = new URL(`https://oauth.zaloapp.com/v4/permission`);
    url.searchParams.set(
      'app_id',
      this.configService.getOrThrow<string>('zalo.appId'),
    );
    url.searchParams.set(
      'redirect_uri',
      this.configService.getOrThrow<string>('zalo.redirectUri'),
    );
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async handleCallback(code: string, state: string): Promise<void> {
    if (!code || !state || state.length > 512) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidOauthCallback'),
      );
    }
    let stage = 'state';
    try {
      const { userId, codeVerifier } = await this.consumeState(state);
      await this.assertUserExists(userId);
      const appId = this.configService.getOrThrow<string>('zalo.appId');
      const appSecret = this.configService.getOrThrow<string>('zalo.appSecret');

      stage = 'token';
      const token = await this.graph.exchangeCodeForToken(
        code,
        appId,
        appSecret,
        codeVerifier,
      );
      if (!token.refresh_token) {
        stage = 'missing_refresh_token';
        throw new ZaloGraphApiException(
          undefined,
          'Zalo refresh token unavailable',
        );
      }
      stage = 'profile';
      const profile = await this.graph.getProfile(token.access_token);
      const expiresInSeconds = Number(token.expires_in);
      const expiresAt = Number.isFinite(expiresInSeconds)
        ? new Date(Date.now() + expiresInSeconds * 1000)
        : null;

      stage = 'save';
      await this.prisma.zaloConnection.upsert({
        where: { userId },
        create: {
          userId,
          zaloUserId: profile.id,
          zaloName: profile.name ?? profile.id,
          avatarUrl: profile.picture?.data?.url,
          accessTokenEncrypted: this.tokens.encrypt(token.access_token),
          refreshTokenEncrypted: this.tokens.encrypt(token.refresh_token),
          expiresAt,
        },
        update: {
          zaloUserId: profile.id,
          zaloName: profile.name ?? profile.id,
          avatarUrl: profile.picture?.data?.url,
          accessTokenEncrypted: this.tokens.encrypt(token.access_token),
          refreshTokenEncrypted: this.tokens.encrypt(token.refresh_token),
          expiresAt,
        },
      });
    } catch (error) {
      if (!(error instanceof ZaloOAuthStateInvalidException)) {
        // Never log callback queries, provider messages or Prisma payloads.
        const provider =
          error instanceof ZaloGraphApiException
            ? error.zaloErrorCode
            : undefined;
        const db = (error as { code?: unknown })?.code;
        const reason = Number.isSafeInteger(provider)
          ? 'zalo=' + provider
          : typeof db === 'string' && /^P\d{4}$/.test(db)
            ? 'db=' + db
            : 'unknown';
        this.logger.warn(
          'Zalo OAuth callback failed stage=' + stage + ' ' + reason,
        );
      }
      throw error;
    }
  }

  async handleDeniedCallback(state: string): Promise<void> {
    if (!state || state.length > 512) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidOauthCallback'),
      );
    }
    await this.consumeState(state);
  }

  async getConnectionStatus(userId: string) {
    const connection = await this.prisma.zaloConnection.findUnique({
      where: { userId },
      select: {
        zaloUserId: true,
        zaloName: true,
        avatarUrl: true,
        expiresAt: true,
        updatedAt: true,
      },
    });
    const configured = this.isConfigured();
    if (!connection) {
      return { connected: false as const, configured };
    }
    return { connected: true as const, configured, ...connection };
  }

  async disconnect(userId: string): Promise<void> {
    await this.prisma.zaloConnection.deleteMany({ where: { userId } });
  }

  /**
   * Refreshes every connection whose access_token is due to expire within
   * `zalo.refreshThresholdSeconds`. Called periodically by ZaloOAuthCron.
   * Each connection is refreshed independently so one bad refresh_token
   * (e.g. expired after ~90 days, forcing the user to reconnect) doesn't
   * block the others.
   */
  async refreshExpiringConnections(): Promise<void> {
    if (!this.isConfigured()) return;
    const thresholdSeconds = this.configService.getOrThrow<number>(
      'zalo.refreshThresholdSeconds',
    );
    const connections = await this.prisma.zaloConnection.findMany({
      where: {
        expiresAt: { lte: new Date(Date.now() + thresholdSeconds * 1000) },
      },
      select: { userId: true, refreshTokenEncrypted: true },
    });

    for (const connection of connections) {
      try {
        await this.refreshConnection(
          connection.userId,
          connection.refreshTokenEncrypted,
        );
      } catch (error) {
        this.logger.warn(
          `Failed to refresh Zalo token for user ${connection.userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private async refreshConnection(
    userId: string,
    refreshTokenEncrypted: string,
  ): Promise<void> {
    const appId = this.configService.getOrThrow<string>('zalo.appId');
    const appSecret = this.configService.getOrThrow<string>('zalo.appSecret');
    const refreshToken = this.tokens.decrypt(refreshTokenEncrypted);

    const token = await this.graph.refreshToken(refreshToken, appId, appSecret);
    const expiresInSeconds = Number(token.expires_in);
    const expiresAt = Number.isFinite(expiresInSeconds)
      ? new Date(Date.now() + expiresInSeconds * 1000)
      : null;

    await this.prisma.zaloConnection.update({
      where: { userId },
      data: {
        accessTokenEncrypted: this.tokens.encrypt(token.access_token),
        refreshTokenEncrypted: this.tokens.encrypt(token.refresh_token),
        expiresAt,
      },
    });
  }

  buildResultRedirect(result: 'connected' | 'error', errorCode?: string) {
    const resultRedirectUri = this.configService.get<string>(
      'zalo.resultRedirectUri',
    );
    if (!resultRedirectUri) return undefined;
    const redirect = new URL(resultRedirectUri);
    if (result === 'connected') {
      redirect.searchParams.set('connected', 'true');
    } else {
      redirect.searchParams.set('error', errorCode ?? 'zalo_oauth_failed');
    }
    return redirect.toString();
  }

  private async consumeState(
    state: string,
  ): Promise<{ userId: string; codeVerifier: string }> {
    const stateRecord = await this.prisma.zaloOAuthState.findUnique({
      where: { state: this.hashState(state) },
    });
    if (!stateRecord || stateRecord.expiresAt <= new Date()) {
      throw new ZaloOAuthStateInvalidException();
    }
    const consumed = await this.prisma.zaloOAuthState.deleteMany({
      where: { id: stateRecord.id, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1) {
      throw new ZaloOAuthStateInvalidException();
    }
    return {
      userId: stateRecord.userId,
      codeVerifier: stateRecord.codeVerifier,
    };
  }

  private hashState(state: string): string {
    return createHash('sha256').update(state).digest('hex');
  }

  private async assertUserExists(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('zalo.userAccountNoLongerAvailable'),
      );
    }
  }
}
