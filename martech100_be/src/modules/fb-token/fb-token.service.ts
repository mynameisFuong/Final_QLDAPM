import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FacebookToken, PageLinkStatus } from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { FacebookOAuthService } from '../facebook/facebook-oauth.service';
import { FacebookService } from '../facebook/facebook.service';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import { InboxSyncService } from '../inbox/inbox-sync.service';
import { ConnectTokenDto } from './dto/connect-token.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { I18nContext } from 'nestjs-i18n';

@Injectable()
export class FbTokenService {
  private readonly logger = new Logger(FbTokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fbGraphService: FbGraphService,
    private readonly configService: ConfigService,
    private readonly tokenEncryption: TokenEncryptionService,
    private readonly facebookOAuthService: FacebookOAuthService,
    private readonly facebookService: FacebookService,
    private readonly inboxSyncService: InboxSyncService,
    private readonly crmAccess: CrmAccessService,
  ) {}

  /**
   * Compatibility wrapper for the Settings API. OAuth state creation and
   * hashing remain centralized in the permission-aware OAuth service.
   */
  async createAuthorizationUrl(
    userId: string,
  ): Promise<{ url: string; state: string }> {
    const url = await this.facebookOAuthService.createAuthorizationUrl(userId);
    return { url, state: new URL(url).searchParams.get('state') ?? '' };
  }

  /**
   * Connects a Facebook user token: exchanges it for a long-lived token,
   * resolves the owning Facebook profile, stores both (token encrypted), then
   * syncs this user's managed Pages right away.
   *
   * That immediate sync matters for a multi-user setup: a Page is one shared
   * row keyed on its Facebook pageId (see syncManagedPages), so whoever
   * connects gets their own fresh Page access token written into that same
   * row instead of waiting for the nightly refresh cron (which only revisits
   * tokens close to expiry) — a second person connecting their account is
   * usable immediately, not up to ~60 days later.
   *
   * Shared by BOTH entry points — the OAuth redirect flow and a token pasted
   * in by hand — so either way the stored record carries the same identity
   * fields the Settings page renders.
   */
  async connect(userId: string, dto: ConnectTokenDto) {
    const appId = this.configService.get<string>('facebook.appId')!;
    const appSecret = this.configService.get<string>('facebook.appSecret')!;

    const exchanged = await this.fbGraphService.exchangeForLongLivedToken(
      dto.userAccessToken,
      appId,
      appSecret,
    );

    // Resolve identity with the long-lived token we are about to store, so a
    // hand-pasted token populates name/avatar exactly like OAuth does.
    const profile = await this.fbGraphService.getProfile(
      exchanged.access_token,
    );

    const expiresAt = this.computeExpiry(exchanged.expires_in);
    const encryptedToken = this.tokenEncryption.encrypt(exchanged.access_token);
    const identity = {
      fbUserId: profile.id,
      fbName: profile.name ?? null,
      fbEmail: profile.email ?? null,
      fbAvatarUrl: profile.picture?.data?.url ?? null,
    };

    await this.prisma.facebookToken.upsert({
      where: { userId },
      create: {
        userId,
        appId,
        appSecret: this.tokenEncryption.encrypt(appSecret),
        userAccessToken: encryptedToken,
        tokenType: 'USER',
        expiresAt,
        isValid: true,
        ...identity,
      },
      update: {
        appSecret: this.tokenEncryption.encrypt(appSecret),
        userAccessToken: encryptedToken,
        expiresAt,
        isValid: true,
        ...identity,
      },
    });

    const pages = await this.syncManagedPages(userId, exchanged.access_token);

    // Pull inbox (conversations + messages, unanswered included) for the
    // pages that came out of this connect, right now — so the inbox isn't
    // empty until the nightly cron's initial pass gets to them. Avatars are
    // already covered: syncManagedPages() above stores each page's `picture`
    // as soon as Facebook lists it.
    const linkedPageIds = pages
      .filter((page) => page.linkStatus === PageLinkStatus.LINKED)
      .map((page) => page.id);
    if (linkedPageIds.length > 0) {
      await this.inboxSyncService
        .syncPages(linkedPageIds)
        .catch((error: Error) =>
          this.logger.warn(
            `Inbox sync on connect failed for user ${userId}: ${error.message}`,
          ),
        );
    }

    return this.getStatus(userId).then((status) => ({ ...status, pages }));
  }

  /**
   * Re-reads ONE Page's access token from Facebook and stores it.
   *
   * Page tokens are derived from the user token, so they go stale on their
   * own — a Page whose token was rotated, or whose role changed, starts
   * failing while every other Page keeps working. This lets that single Page
   * recover without making the user reconnect their whole account (which is
   * what `connect`/`refresh` do, re-reading every Page at once).
   *
   * Accepts either our row id or the Facebook page id, like the insights
   * endpoints do, and returns the full row (token included) because callers
   * hand it straight to the insights sync.
   *
   * Not scoped to `userId`: a Page is a shared resource, so any authenticated
   * user may trigger this, using THEIR OWN Facebook token to re-read it. If
   * their token doesn't actually manage this Page, Facebook simply won't
   * list it back (see the `fresh` lookup below) and this fails honestly.
   */
  async refreshPageToken(userId: string, pageId: string) {
    const page = await this.prisma.facebookPage.findFirst({
      where: { OR: [{ id: pageId }, { pageId }] },
    });
    if (!page) {
      throw new NotFoundException(
        I18nContext.current()!.t('facebook.pageNotFound'),
      );
    }

    // Throws FACEBOOK_TOKEN_EXPIRED when the user token itself is the
    // problem, which is the honest error here: no user token, no Page token.
    const userAccessToken =
      await this.facebookService.getValidAccessToken(userId);
    const { data } = await this.fbGraphService.getManagedPages(
      userAccessToken,
      this.configService.get<number>('facebook.pagesSyncLimit')!,
      userId,
    );

    const fresh = data.find((candidate) => candidate.id === page.pageId);
    if (!fresh) {
      throw new BadRequestException(
        I18nContext.current()!.t('facebook.pageNoLongerReturned') +
          'Hãy kiểm tra quyền quản trị Page rồi kết nối lại.',
      );
    }

    if (!fresh.access_token) {
      // Keep the page, record why it is unusable, and say so — this is the
      // "chưa liên kết" case, not a transient failure.
      await this.prisma.facebookPage.update({
        where: { id: page.id },
        data: { linkStatus: PageLinkStatus.NOT_LINKED },
      });
      throw new BadRequestException(
        I18nContext.current()!.t('facebook.pageAccessTokenNotGranted') +
          'dấu "chưa liên kết". Hãy kiểm tra vai trò quản trị của bạn trên ' +
          'Page rồi kết nối lại.',
      );
    }

    // Records that this user has linked this Page — no token in it, just the
    // relationship, for attribution (see FacebookPageConnection).
    await this.prisma.facebookPageConnection.upsert({
      where: { pageId_userId: { pageId: page.id, userId } },
      create: { pageId: page.id, userId },
      update: {},
    });

    return this.prisma.facebookPage.update({
      where: { id: page.id },
      data: {
        pageName: fresh.name,
        pageAccessToken: this.tokenEncryption.encrypt(fresh.access_token),
        category: fresh.category,
        avatarUrl: fresh.picture?.data?.url,
        isActive: true,
        linkStatus: PageLinkStatus.LINKED,
      },
    });
  }

  /** Drops the encrypted token so a Page row is safe to return. */
  sanitizePage<T extends { pageAccessToken?: string | null }>(
    page: T,
  ): Omit<T, 'pageAccessToken'> {
    const safe: Partial<T> = { ...page };
    delete safe.pageAccessToken;
    return safe as Omit<T, 'pageAccessToken'>;
  }

  private async syncManagedPages(userId: string, longLivedUserToken: string) {
    const { data } = await this.fbGraphService.getManagedPages(
      longLivedUserToken,
      this.configService.get<number>('facebook.pagesSyncLimit')!,
      userId,
    );

    const pages = await Promise.all(
      data.map(async (page) => {
        // Facebook can list a page without handing back a token for it. Store
        // the page anyway, flagged NOT_LINKED, so it is visible as "chưa liên
        // kết" rather than silently missing — and keep any token we already
        // hold rather than overwriting it with nothing.
        const pageAccessToken = page.access_token;
        const linked = Boolean(pageAccessToken);
        const identity = {
          pageName: page.name,
          category: page.category,
          avatarUrl: page.picture?.data?.url,
          isActive: true,
          linkStatus: linked
            ? PageLinkStatus.LINKED
            : PageLinkStatus.NOT_LINKED,
        };
        const token = linked
          ? { pageAccessToken: this.tokenEncryption.encrypt(pageAccessToken!) }
          : {};

        // A Page is a shared resource (one row per Facebook Page, not per
        // connecting user, and not owned by any one of them) — upsert on
        // pageId alone.
        const saved = await this.prisma.facebookPage.upsert({
          where: { pageId: page.id },
          create: { pageId: page.id, ...identity, ...token },
          update: { ...identity, ...token },
        });

        // Records that this user has linked this Page — no token in it
        // (the token above is shared on the Page itself), just the
        // relationship, for attribution (see FacebookPageConnection).
        if (linked) {
          await this.prisma.facebookPageConnection.upsert({
            where: { pageId_userId: { pageId: saved.id, userId } },
            create: { pageId: saved.id, userId },
            update: {},
          });
        }

        return saved;
      }),
    );

    const notLinked = pages.filter(
      (page) => page.linkStatus === PageLinkStatus.NOT_LINKED,
    );
    if (notLinked.length > 0) {
      this.logger.warn(
        `${notLinked.length}/${pages.length} page(s) listed without an access ` +
          `token for user ${userId}; marked NOT_LINKED: ` +
          notLinked.map((page) => page.pageName).join(', '),
      );
    }
    this.logger.log(
      `Synced ${pages.length} managed page(s) for user ${userId} ` +
        `(${pages.length - notLinked.length} linked)`,
    );

    return pages.map((page) => this.sanitizePage(page));
  }

  /**
   * Same shape as getStatus(), but reads isValid/expiresAt straight off the
   * stored row instead of re-verifying the token against the Graph API. Use
   * this for routine status checks (e.g. Settings page) where the token was
   * already validated by a recent connect/refresh/cron sweep — calling
   * debugToken on every poll is both unnecessary and fails outright from an
   * IP Facebook hasn't allow-listed for this app (code 190), which otherwise
   * makes an already-connected account look disconnected.
   */
  async getCachedStatus(userId: string) {
    const token = await this.findTokenOrThrow(userId);
    return {
      ...this.sanitizeToken(token),
      isValid: token.isValid,
      expiresAt: token.expiresAt,
    };
  }

  /**
   * Returns the decrypted PAGE access token for `pageId` (Facebook's own id,
   * not our row id) — distinct from `getCachedStatus`'s USER token. Meant for
   * the same "Next.js route handlers, server-side only, never forwarded to
   * the browser" use as `access-token` above, this time so the Graph API
   * Send call can be made directly from there instead of round-tripping
   * through this backend.
   *
   * `assertFacebookReply` is the same gate `InboxController.sendMessage`
   * checks before sending — caller must hold canReplyMessage on this exact
   * page, not just any valid session.
   */
  async getPageAccessTokenForReply(
    userId: string,
    pageId: string,
  ): Promise<string> {
    await this.crmAccess.assertFacebookReply(userId, pageId);
    const page = await this.prisma.facebookPage.findFirst({
      where: { pageId },
    });
    if (!page?.pageAccessToken) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.pageNotFoundOrNotLinked'),
      );
    }
    return this.tokenEncryption.decrypt(page.pageAccessToken);
  }

  async getStatus(userId: string) {
    const token = await this.findTokenOrThrow(userId);

    const appId = this.configService.get<string>('facebook.appId')!;
    const appSecret = this.configService.get<string>('facebook.appSecret')!;
    const appAccessToken = `${appId}|${appSecret}`;

    try {
      const debug = await this.fbGraphService.debugToken(
        this.tokenEncryption.decrypt(token.userAccessToken),
        appAccessToken,
        userId,
      );

      const isValid = debug.data.is_valid;
      const expiresAt = debug.data.expires_at
        ? new Date(debug.data.expires_at * 1000)
        : token.expiresAt;

      await this.prisma.facebookToken.update({
        where: { userId },
        data: { isValid, expiresAt },
      });

      return { ...this.sanitizeToken(token), isValid, expiresAt };
    } catch {
      return {
        ...this.sanitizeToken(token),
        isValid: false,
        error: 'facebook_status_unavailable',
      };
    }
  }

  /**
   * Re-exchanges a token for a fresh long-lived token: either a brand new
   * token supplied by the caller, or the currently stored one (Facebook
   * allows a long-lived token to be exchanged again before it expires).
   */
  async refresh(userId: string, dto: RefreshTokenDto) {
    const token = await this.findTokenOrThrow(userId);
    const appId = this.configService.get<string>('facebook.appId')!;
    const appSecret = this.configService.get<string>('facebook.appSecret')!;

    const inputToken =
      dto.newAccessToken ?? this.tokenEncryption.decrypt(token.userAccessToken);

    const exchanged = await this.fbGraphService.exchangeForLongLivedToken(
      inputToken,
      appId,
      appSecret,
    );
    const expiresAt = this.computeExpiry(exchanged.expires_in);

    const updated = await this.prisma.facebookToken.update({
      where: { userId },
      data: {
        userAccessToken: this.tokenEncryption.encrypt(exchanged.access_token),
        expiresAt,
        isValid: true,
      },
    });

    await this.syncManagedPages(userId, exchanged.access_token);

    return this.sanitizeToken(updated);
  }

  /**
   * Scans tokens expiring within the configured warning window and attempts
   * to silently refresh them. Runs nightly via FbTokenCron.
   */
  async refreshExpiringTokens(): Promise<{
    checked: number;
    refreshed: number;
    failed: number;
  }> {
    const warningDays = this.configService.get<number>(
      'facebook.tokenExpiryWarningDays',
    )!;
    const threshold = new Date();
    threshold.setDate(threshold.getDate() + warningDays);

    const expiringTokens = await this.prisma.facebookToken.findMany({
      where: {
        isValid: true,
        expiresAt: { lte: threshold },
      },
    });

    let refreshed = 0;
    let failed = 0;

    for (const token of expiringTokens) {
      try {
        await this.refresh(token.userId, {});
        refreshed += 1;
      } catch {
        failed += 1;
        this.logger.warn(
          `Failed to auto-refresh token for user ${token.userId}. Reconnect required.`,
        );
        await this.prisma.facebookToken.updateMany({
          where: { userId: token.userId },
          data: { isValid: false },
        });
      }
    }

    this.logger.log(
      `Token refresh sweep: checked=${expiringTokens.length} refreshed=${refreshed} failed=${failed}`,
    );

    return { checked: expiringTokens.length, refreshed, failed };
  }

  private async findTokenOrThrow(userId: string) {
    const token = await this.prisma.facebookToken.findUnique({
      where: { userId },
    });
    if (!token) {
      throw new NotFoundException(
        I18nContext.current()!.t('facebook.noTokenConnected'),
      );
    }
    return token;
  }

  /** Strips the encrypted token blob and the app secret from an API response. */
  private sanitizeToken(token: FacebookToken) {
    const safe: Partial<FacebookToken> = { ...token };
    delete safe.userAccessToken;
    delete safe.appSecret;
    return safe;
  }

  private computeExpiry(expiresInSeconds?: number): Date | null {
    if (!expiresInSeconds) {
      return null;
    }
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + expiresInSeconds);
    return expiresAt;
  }
}
