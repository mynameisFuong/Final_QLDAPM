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
  private readonly pageAvatarCache = new Map<
    string,
    { buffer: Buffer; contentType: string; expiresAt: number }
  >();
  private readonly postMediaCache = new Map<
    string,
    { buffer: Buffer; contentType: string; expiresAt: number }
  >();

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

  /**
   * Fetches and caches a Facebook Page's live profile image via Graph API
   * using the stored Page Access Token so expired signed `scontent` URLs in
   * the database never break avatars across the UI.
   */
  async getPageAvatar(
    pageIdentifier: string,
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    const trimmed = pageIdentifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        trimmed,
      );
    const isNumericId = /^\d{5,30}$/.test(trimmed);
    if (!isUuid && !isNumericId) return null;

    const cached = this.pageAvatarCache.get(trimmed);
    if (cached && cached.expiresAt > Date.now()) {
      return { buffer: cached.buffer, contentType: cached.contentType };
    }

    const resource = await this.prisma.facebookPageResource.findFirst({
      where: isUuid ? { id: trimmed } : { facebookPageId: trimmed },
      select: {
        id: true,
        facebookPageId: true,
        pictureUrl: true,
        connections: {
          where: { status: 'ACTIVE', pageTokenEncrypted: { not: null } },
          select: { pageTokenEncrypted: true },
          take: 1,
        },
      },
    });

    const fbPageId = resource?.facebookPageId ?? (isNumericId ? trimmed : null);
    const legacyPage = fbPageId
      ? await this.prisma.facebookPage.findFirst({
          where: { pageId: fbPageId },
          select: { pageId: true, pageAccessToken: true, avatarUrl: true },
        })
      : isUuid
        ? await this.prisma.facebookPage.findFirst({
            where: { id: trimmed },
            select: { pageId: true, pageAccessToken: true, avatarUrl: true },
          })
        : null;

    const resolvedFbPageId = fbPageId ?? legacyPage?.pageId ?? null;
    if (!resource && !legacyPage) return null;

    let pageToken: string | null = null;
    const encryptedOAuth = resource?.connections[0]?.pageTokenEncrypted;
    if (encryptedOAuth) {
      try {
        pageToken = this.tokenEncryption.decrypt(encryptedOAuth);
      } catch {
        pageToken = null;
      }
    }
    if (!pageToken && legacyPage?.pageAccessToken) {
      try {
        pageToken = this.tokenEncryption.decrypt(legacyPage.pageAccessToken);
      } catch {
        pageToken = null;
      }
    }

    const candidates: string[] = [];
    if (resolvedFbPageId && pageToken) {
      candidates.push(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedFbPageId)}/picture?type=large&access_token=${encodeURIComponent(pageToken)}`,
      );
    }
    if (resolvedFbPageId) {
      candidates.push(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(resolvedFbPageId)}/picture?type=large`,
      );
    }
    const storedUrl = resource?.pictureUrl ?? legacyPage?.avatarUrl ?? null;
    if (storedUrl && /^https:\/\//i.test(storedUrl)) {
      candidates.push(storedUrl);
    }

    for (const url of candidates) {
      try {
        const res = await fetch(url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(8_000),
        });
        const contentType = res.headers.get('content-type') ?? '';
        if (!res.ok || !contentType.toLowerCase().startsWith('image/')) {
          continue;
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.byteLength === 0) continue;

        if (this.pageAvatarCache.size >= 200) {
          const oldestKey = this.pageAvatarCache.keys().next().value;
          if (oldestKey) this.pageAvatarCache.delete(oldestKey);
        }
        const entry = {
          buffer,
          contentType,
          expiresAt: Date.now() + 60 * 60 * 1000,
        };
        this.pageAvatarCache.set(trimmed, entry);
        if (resolvedFbPageId) {
          this.pageAvatarCache.set(resolvedFbPageId, entry);
        }
        if (resource?.id) {
          this.pageAvatarCache.set(resource.id, entry);
        }
        return { buffer, contentType };
      } catch {
        // Try next candidate URL.
      }
    }

    return null;
  }

  /**
   * Fetches a synced Facebook post's image and caches it in memory. When the
   * stored signed `scontent` URL in `page_post_insights.image_urls` has
   * expired (`oe=` signature timeout), transparently queries Graph API with the
   * Page Access Token for a fresh URL and persists it back to the database.
   */
  async getPostMedia(
    postIdentifier: string,
  ): Promise<{ buffer: Buffer; contentType: string } | null> {
    const trimmed = postIdentifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        trimmed,
      );
    const isFbPostId = /^\d{5,30}_\d{5,30}$/.test(trimmed);
    if (!isUuid && !isFbPostId) return null;

    const cached = this.postMediaCache.get(trimmed);
    if (cached && cached.expiresAt > Date.now()) {
      return { buffer: cached.buffer, contentType: cached.contentType };
    }

    const post = await this.prisma.pagePostInsight.findFirst({
      where: isUuid ? { id: trimmed } : { postId: trimmed },
      select: {
        id: true,
        postId: true,
        imageUrls: true,
        page: {
          select: {
            pageId: true,
            pageAccessToken: true,
          },
        },
      },
    });
    if (!post) return null;

    const fetchImage = async (
      url: string,
    ): Promise<{ buffer: Buffer; contentType: string } | null> => {
      if (!/^https:\/\//i.test(url)) return null;
      try {
        const res = await fetch(url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(8_000),
        });
        const contentType = res.headers.get('content-type') ?? '';
        if (!res.ok || !contentType.toLowerCase().startsWith('image/')) {
          return null;
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.byteLength === 0) return null;
        return { buffer, contentType };
      } catch {
        return null;
      }
    };

    const storeInCache = (result: { buffer: Buffer; contentType: string }) => {
      if (this.postMediaCache.size >= 400) {
        const oldestKey = this.postMediaCache.keys().next().value;
        if (oldestKey) this.postMediaCache.delete(oldestKey);
      }
      const entry = {
        ...result,
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
      };
      this.postMediaCache.set(trimmed, entry);
      this.postMediaCache.set(post.postId, entry);
      this.postMediaCache.set(post.id, entry);
    };

    // 1. Try already-stored URL first (0 Graph API calls while still valid).
    const storedUrls = Array.isArray(post.imageUrls)
      ? (post.imageUrls as unknown[]).filter(
          (u): u is string => typeof u === 'string' && /^https:\/\//i.test(u),
        )
      : [];
    for (const url of storedUrls.slice(0, 2)) {
      const hit = await fetchImage(url);
      if (hit) {
        storeInCache(hit);
        return hit;
      }
    }

    // 2. Stored URL missing or expired — resolve Page Access Token and refresh from Graph API.
    let pageToken: string | null = null;
    if (post.page?.pageId) {
      const resource = await this.prisma.facebookPageResource.findFirst({
        where: { facebookPageId: post.page.pageId },
        select: {
          connections: {
            where: { status: 'ACTIVE', pageTokenEncrypted: { not: null } },
            select: { pageTokenEncrypted: true },
            take: 1,
          },
        },
      });
      const encryptedOAuth = resource?.connections[0]?.pageTokenEncrypted;
      if (encryptedOAuth) {
        try {
          pageToken = this.tokenEncryption.decrypt(encryptedOAuth);
        } catch {
          pageToken = null;
        }
      }
    }
    if (!pageToken && post.page?.pageAccessToken) {
      try {
        pageToken = this.tokenEncryption.decrypt(post.page.pageAccessToken);
      } catch {
        pageToken = null;
      }
    }
    if (!pageToken) return null;

    try {
      const graphUrl =
        `https://graph.facebook.com/v21.0/${encodeURIComponent(post.postId)}` +
        `?fields=${encodeURIComponent('full_picture,attachments{media,subattachments{media}}')}` +
        `&access_token=${encodeURIComponent(pageToken)}`;
      const graphRes = await fetch(graphUrl, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!graphRes.ok) return null;
      const body = (await graphRes.json()) as {
        full_picture?: string;
        attachments?: {
          data?: Array<{
            media?: { image?: { src?: string } };
            subattachments?: {
              data?: Array<{ media?: { image?: { src?: string } } }>;
            };
          }>;
        };
      };

      const freshUrls: string[] = [];
      for (const att of body.attachments?.data ?? []) {
        if (att.media?.image?.src) freshUrls.push(att.media.image.src);
        for (const sub of att.subattachments?.data ?? []) {
          if (sub.media?.image?.src) freshUrls.push(sub.media.image.src);
        }
      }
      if (body.full_picture && !freshUrls.includes(body.full_picture)) {
        freshUrls.push(body.full_picture);
      }

      const deduped = Array.from(new Set(freshUrls));
      for (const freshUrl of deduped.slice(0, 3)) {
        const hit = await fetchImage(freshUrl);
        if (hit) {
          storeInCache(hit);
          // Persist refreshed URLs back to DB in the background so future loads stay fast.
          void this.prisma.pagePostInsight
            .update({
              where: { id: post.id },
              data: { imageUrls: deduped },
            })
            .catch(() => undefined);
          return hit;
        }
      }
    } catch {
      return null;
    }

    return null;
  }
}
