import { Injectable, Logger } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookTokenExpiredException } from '../fb-graph/fb-graph.exceptions';

/** What a caller is allowed to see about a linked account — never the token. */
export interface FacebookLinkStatus {
  connected: boolean;
  fbUserId: string | null;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
  expiresAt: Date | null;
  isValid: boolean;
  /** True once expiresAt is in the past (or the token was flagged invalid). */
  isExpired: boolean;
  /** Null when there is no expiry (never-expiring Page tokens) or no link. */
  daysUntilExpiry: number | null;
  connectedAt: Date | null;
}

/**
 * The single place the app resolves a usable Facebook access token.
 *
 * This replaces the old FACEBOOK_GRAPH_API_TOKEN environment variable: tokens
 * are now per-user rows in `facebook_tokens`, encrypted at rest, so each user
 * acts as their own Facebook identity instead of everyone sharing one
 * hardcoded token.
 */
@Injectable()
export class FacebookService {
  private readonly logger = new Logger(FacebookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenEncryption: TokenEncryptionService,
  ) {}

  /**
   * Resolves the decrypted Facebook access token for `userId`.
   *
   * Throws 401 FACEBOOK_TOKEN_EXPIRED when there is no link, when the stored
   * token was flagged invalid by a previous Graph call, or when `expiresAt`
   * has passed — so callers never send a dead token to Facebook.
   */
  async getValidAccessToken(userId: string): Promise<string> {
    const record = await this.prisma.facebookToken.findUnique({
      where: { userId },
    });

    if (!record) {
      throw new FacebookTokenExpiredException('NOT_CONNECTED');
    }

    if (!record.isValid) {
      throw new FacebookTokenExpiredException('INVALIDATED');
    }

    // A null expiresAt means "no known expiry" (Facebook does issue such
    // tokens); only treat an actual past date as expired.
    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      this.logger.warn(
        `Facebook token for user ${userId} expired at ${record.expiresAt.toISOString()}`,
      );
      // Persist the state so the settings UI and the refresh cron agree.
      await this.prisma.facebookToken
        .update({ where: { userId }, data: { isValid: false } })
        .catch(() => undefined);
      throw new FacebookTokenExpiredException('EXPIRED');
    }

    return this.tokenEncryption.decrypt(record.userAccessToken);
  }

  /** Read-only link status for the Settings page. Never exposes the token. */
  async getLinkStatus(userId: string): Promise<FacebookLinkStatus> {
    const record = await this.prisma.facebookToken.findUnique({
      where: { userId },
    });

    if (!record) {
      return {
        connected: false,
        fbUserId: null,
        name: null,
        email: null,
        avatarUrl: null,
        expiresAt: null,
        isValid: false,
        isExpired: false,
        daysUntilExpiry: null,
        connectedAt: null,
      };
    }

    const isExpired =
      !record.isValid ||
      (record.expiresAt !== null && record.expiresAt.getTime() <= Date.now());

    return {
      connected: true,
      fbUserId: record.fbUserId,
      name: record.fbName,
      email: record.fbEmail,
      avatarUrl: record.fbAvatarUrl,
      expiresAt: record.expiresAt,
      isValid: record.isValid && !isExpired,
      isExpired,
      daysUntilExpiry: record.expiresAt
        ? Math.ceil(
            (record.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
          )
        : null,
      connectedAt: record.createdAt,
    };
  }

  /**
   * Unlinks the Facebook account: removes this user's token row only.
   *
   * Pages are a shared resource (several accounts can manage the same
   * Page), so disconnecting one account must not deactivate them — another
   * user's token may still be managing the exact same Pages. A Page that
   * truly has no one managing it anymore is caught the normal way: its
   * token eventually fails a sync (code 190) rather than being deactivated
   * here on a guess.
   */
  async disconnect(userId: string): Promise<{ disconnected: boolean }> {
    const existing = await this.prisma.facebookToken.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!existing) {
      return { disconnected: false };
    }

    await this.prisma.facebookToken.delete({ where: { userId } });

    this.logger.log(`Facebook account disconnected for user ${userId}`);
    return { disconnected: true };
  }
}
