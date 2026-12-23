import { facebookState } from './facebook-local-callback';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { PageLinkStatus, Prisma, UserRole } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { FbGraphService, FbPageAccount } from '../fb-graph/fb-graph.service';
import { InboxSyncService } from '../inbox/inbox-sync.service';
import { FacebookTokenService } from './facebook-token.service';
import { I18nContext } from 'nestjs-i18n';

export class FacebookOAuthStateInvalidException extends UnauthorizedException {
  constructor() {
    super('Facebook OAuth state is invalid');
  }
}

type ClaimedOAuthState =
  | { alreadyCompleted: true }
  | {
      alreadyCompleted: false;
      id: string;
      userId: string;
      pendingHash: string;
      completedHash: string;
    };

@Injectable()
export class FacebookOAuthService {
  private readonly logger = new Logger(FacebookOAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly graph: FbGraphService,
    private readonly tokens: FacebookTokenService,
    private readonly inboxSync: InboxSyncService,
  ) {}

  async createAuthorizationUrl(userId: string): Promise<string> {
    await this.assertUserExists(userId);
    const ttlSeconds = this.configService.getOrThrow<number>(
      'facebook.oauthStateTtlSeconds',
    );
    const state = facebookState(ttlSeconds);
    const stateHash = this.hashState(state);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await this.prisma.$transaction([
      this.prisma.facebookOAuthState.deleteMany({
        where: {
          userId,
          expiresAt: { lte: new Date() },
        },
      }),
      this.prisma.facebookOAuthState.create({
        data: { userId, state: stateHash, expiresAt },
      }),
    ]);

    const version = this.configService.getOrThrow<string>(
      'facebook.graphApiVersion',
    );
    const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
    url.searchParams.set(
      'client_id',
      this.configService.getOrThrow<string>('facebook.appId'),
    );
    url.searchParams.set(
      'redirect_uri',
      this.configService.getOrThrow<string>('facebook.redirectUri'),
    );
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    const scopes =
      this.configService.get<string[]>('facebook.oauthScopes') ?? [];
    if (scopes.length > 0) {
      url.searchParams.set('scope', scopes.join(','));
    }
    return url.toString();
  }

  async handleCallback(code: string, state: string): Promise<void> {
    if (!code || !state || state.length > 512) {
      throw new BadRequestException(
        I18nContext.current()!.t('facebook.invalidOauthCallback'),
      );
    }
    const claimedState = await this.claimState(state);
    // Meta's business OAuth dialog can revisit the callback after the first
    // successful redirect. The authorization code and state are both
    // one-time values, so do not exchange or persist anything twice; simply
    // make the duplicate callback idempotent.
    if (claimedState.alreadyCompleted) return;

    const userId = claimedState.userId;
    await this.assertUserExists(userId);
    const appId = this.configService.getOrThrow<string>('facebook.appId');
    const appSecret =
      this.configService.getOrThrow<string>('facebook.appSecret');
    const redirectUri = this.configService.getOrThrow<string>(
      'facebook.redirectUri',
    );

    const shortLived = await this.graph.exchangeCodeForToken(
      code,
      redirectUri,
      appId,
      appSecret,
    );
    const longLived = await this.graph.exchangeForLongLivedToken(
      shortLived.access_token,
      appId,
      appSecret,
    );
    const pagesSyncLimit = this.configService.get<number>(
      'facebook.pagesSyncLimit',
    )!;
    const [profile, managedPages] = await Promise.all([
      this.graph.getProfile(longLived.access_token),
      this.graph.getManagedPages(longLived.access_token, pagesSyncLimit),
    ]);
    const expiresAt = longLived.expires_in
      ? new Date(Date.now() + longLived.expires_in * 1000)
      : null;

    // An org admin approving their own just-connected Pages is circular —
    // skip the PageAccessRequest/approve round trip and grant full
    // permissions outright, same rule CrmAccessService.scope() uses
    // ("earliest membership" role) for who counts as that org's admin.
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: { role: true },
    });
    const isOrgAdmin = membership?.role === 'ADMIN';

    const linkedPageIds = await this.persistWithRetry(async (tx) => {
      const linkedPageIds: string[] = [];
      const connection = await tx.facebookConnection.upsert({
        where: {
          userId_facebookUserId: { userId, facebookUserId: profile.id },
        },
        create: {
          userId,
          facebookUserId: profile.id,
          facebookName: profile.name ?? profile.id,
          accessTokenEncrypted: this.tokens.encrypt(longLived.access_token),
          expiresAt,
          status: 'ACTIVE',
        },
        update: {
          facebookName: profile.name ?? profile.id,
          accessTokenEncrypted: this.tokens.encrypt(longLived.access_token),
          expiresAt,
          status: 'ACTIVE',
        },
      });

      // Preserve main's single-account token/status/CRM projection. The normalized
      // connection tables are authoritative for the new permission-aware flow.
      const legacyToken = {
        appId,
        appSecret: this.tokens.encrypt(appSecret),
        userAccessToken: this.tokens.encrypt(longLived.access_token),
        expiresAt,
        isValid: true,
        fbUserId: profile.id,
        fbName: profile.name,
        fbEmail: profile.email,
      };
      await tx.facebookToken.upsert({
        where: { userId },
        create: { userId, ...legacyToken },
        update: legacyToken,
      });

      await tx.facebookPageAccessConnection.updateMany({
        where: { connectionId: connection.id },
        data: { status: 'UNAVAILABLE' },
      });

      await this.savePages(
        tx,
        userId,
        connection.id,
        managedPages.data,
        isOrgAdmin,
        linkedPageIds,
      );
      return linkedPageIds;
    });

    // Pull this user's inbox right away — same reasoning as the
    // pasted-token flow (FbTokenService.connect): without this, a freshly
    // OAuth-connected page sits LINKED with an empty inbox until either the
    // nightly sync cron runs (often disabled, see FB_INBOX_SYNC_ENABLED) or
    // someone clicks "Reload" by hand.
    if (linkedPageIds.length > 0) {
      await this.inboxSync
        .syncPages(linkedPageIds)
        .catch((error: Error) =>
          this.logger.warn(
            `Inbox sync on OAuth connect failed for user ${userId}: ${error.message}`,
          ),
        );
    }

    await this.markStateCompleted(claimedState);
  }

  // Discover pages created after OAuth without replacing existing permissions,
  // reactivating revoked links, or treating an empty result as a disconnect.
  async discoverPages(userId: string) {
    const connections = await this.prisma.facebookConnection.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true, updatedAt: true },
    });
    const limit = this.configService.getOrThrow<number>(
      'facebook.pagesSyncLimit',
    );
    const added = new Set<string>();
    for (const connection of connections) {
      const token = await this.tokens.getFacebookUserToken(
        userId,
        connection.id,
      );
      const { data } = await this.graph.getManagedPages(token, limit);
      if (!data.length) continue;
      const ids = await this.persistWithRetry(async (tx) => {
        const current = await tx.facebookConnection.findFirst({
          where: {
            id: connection.id,
            userId,
            status: 'ACTIVE',
            updatedAt: connection.updatedAt,
          },
          select: {
            pageConnections: {
              select: { page: { select: { facebookPageId: true } } },
            },
          },
        });
        if (!current) return [];
        const known = new Set(
          current.pageConnections.map((link) => link.page.facebookPageId),
        );
        const fresh = data.filter(
          (page) => page.access_token && !known.has(page.id),
        );
        if (!fresh.length) return [];
        const membership = await tx.organizationMember.findFirst({
          where: { userId },
          orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          select: { role: true },
        });
        const linked: string[] = [];
        await this.savePages(
          tx,
          userId,
          connection.id,
          fresh,
          membership?.role === 'ADMIN',
          linked,
          true,
        );
        return linked;
      });
      ids.forEach((id) => added.add(id));
    }
    return { added: added.size };
  }

  private async savePages(
    tx: Prisma.TransactionClient,
    userId: string,
    connectionId: string,
    pages: FbPageAccount[],
    isOrgAdmin: boolean,
    linkedPageIds: string[],
    discovery = false,
  ) {
    for (const remotePage of pages) {
      const page = await tx.facebookPageResource.upsert({
        where: { facebookPageId: remotePage.id },
        create: {
          facebookPageId: remotePage.id,
          name: remotePage.name,
          category: remotePage.category,
          pictureUrl: remotePage.picture?.data?.url,
        },
        update: {
          name: remotePage.name,
          category: remotePage.category,
          pictureUrl: remotePage.picture?.data?.url,
        },
      });

      if (isOrgAdmin) {
        const fullAccess = {
          canView: true,
          canCreatePost: true,
          canReplyComment: true,
          canReplyMessage: true,
          canViewAnalytics: true,
        };
        await tx.userPagePermission.upsert({
          where: { userId_pageId: { userId, pageId: page.id } },
          create: { userId, pageId: page.id, ...fullAccess },
          update: discovery ? {} : fullAccess,
        });
      }
      {
        // FacebookPage is a shared resource (one row per Facebook Page,
        // not per connecting user) — upsert on pageId alone, and record
        // the user/page relationship separately via FacebookPageConnection.
        const linked = Boolean(remotePage.access_token);
        const legacyPage = {
          pageName: remotePage.name,
          category: remotePage.category,
          avatarUrl: remotePage.picture?.data?.url,
          ...(discovery ? {} : { isActive: true }),
        };
        const legacyToken = linked
          ? {
              pageAccessToken: this.tokens.encrypt(remotePage.access_token!),
            }
          : {};

        const legacySavedPage = await tx.facebookPage.upsert({
          where: { pageId: remotePage.id },
          create: {
            pageId: remotePage.id,
            ...legacyPage,
            ...legacyToken,
            linkStatus: linked
              ? PageLinkStatus.LINKED
              : PageLinkStatus.NOT_LINKED,
          },
          // A missing access_token on THIS reconnect call must not demote
          // an already-linked page: Facebook can omit it for reasons
          // unrelated to revocation (scope not re-granted, paging, cached
          // consent). Only ever upgrade to LINKED here; downgrading needs
          // an explicit unlink signal, not a silent re-auth side effect.
          update: linked
            ? {
                ...legacyPage,
                ...legacyToken,
                linkStatus: PageLinkStatus.LINKED,
              }
            : legacyPage,
        });

        if (linked) {
          await tx.facebookPageConnection.upsert({
            where: {
              pageId_userId: { pageId: legacySavedPage.id, userId },
            },
            create: { pageId: legacySavedPage.id, userId },
            update: {},
          });
          linkedPageIds.push(legacySavedPage.id);
        }
      }
      await tx.facebookPageAccessConnection.upsert({
        where: {
          pageId_connectionId: {
            pageId: page.id,
            connectionId: connectionId,
          },
        },
        create: {
          pageId: page.id,
          connectionId: connectionId,
          pageTokenEncrypted: remotePage.access_token
            ? this.tokens.encrypt(remotePage.access_token)
            : null,
          status: remotePage.access_token ? 'ACTIVE' : 'UNAVAILABLE',
        },
        update: {
          pageTokenEncrypted: remotePage.access_token
            ? this.tokens.encrypt(remotePage.access_token)
            : null,
          status: remotePage.access_token ? 'ACTIVE' : 'UNAVAILABLE',
        },
      });
    }
  }

  /**
   * Disconnects this user's Facebook login: marks their `FacebookConnection`
   * rows as DISCONNECTED and revokes the per-page tokens issued through them.
   *
   * `FacebookPageResource` is a shared row (several users can manage the
   * same Page), so this never touches it or `UserPagePermission` — another
   * user's connection may still manage the same Pages, and if this user
   * reconnects later they keep whatever permissions were already granted.
   */
  async disconnect(userId: string): Promise<{ disconnected: boolean }> {
    return this.persistWithRetry(async (tx) => {
      const connections = await tx.facebookConnection.findMany({
        where: { userId, status: 'ACTIVE' },
        select: {
          id: true,
          facebookUserId: true,
          pageConnections: { select: { page: { select: { facebookPageId: true } } } },
        },
      });
      if (!connections.length) return { disconnected: false };

      const ids = connections.map((item) => item.id);
      await tx.facebookPageAccessConnection.updateMany({
        where: { connectionId: { in: ids } },
        data: { status: 'REVOKED', pageTokenEncrypted: null },
      });
      await tx.facebookConnection.updateMany({
        where: { userId, id: { in: ids } },
        // The legacy schema requires a non-null value. Reconnect replaces it.
        data: { status: 'DISCONNECTED', accessTokenEncrypted: '' },
      });
      await tx.facebookToken.deleteMany({
        where: { userId, fbUserId: { in: connections.map((item) => item.facebookUserId) } },
      });

      // CRM and background jobs still read the single-token Page projection.
      // Prefer a remaining authorized grant and retain independently linked Pages.
      const pageIds = [...new Set(connections.flatMap((item) =>
        item.pageConnections.map(({ page }) => page.facebookPageId),
      ))];
      if (pageIds.length) {
        await tx.facebookPageConnection.deleteMany({
          where: { userId, page: { pageId: { in: pageIds } } },
        });
        const remaining = await tx.facebookPageAccessConnection.findMany({
          where: {
            page: { facebookPageId: { in: pageIds } },
            connection: { status: 'ACTIVE', userId: { not: userId } },
            status: 'ACTIVE',
            pageTokenEncrypted: { not: null },
          },
          select: { page: { select: { facebookPageId: true } }, pageTokenEncrypted: true },
          orderBy: { updatedAt: 'desc' },
        });
        const replaced = new Set<string>();
        for (const grant of remaining) {
          const pageId = grant.page.facebookPageId;
          if (replaced.has(pageId) || !grant.pageTokenEncrypted) continue;
          await tx.facebookPage.updateMany({
            where: { pageId },
            data: { pageAccessToken: grant.pageTokenEncrypted },
          });
          replaced.add(pageId);
        }
        await tx.facebookPage.updateMany({
          where: {
            pageId: { in: pageIds.filter((id) => !replaced.has(id)) },
            connections: { none: {} },
          },
          data: { pageAccessToken: null, linkStatus: PageLinkStatus.NOT_LINKED },
        });
      }
      return { disconnected: true };
    });
  }

  /**
   * Read-only OAuth link status for the Settings page — the `FacebookConnection`
   * counterpart to `FacebookService.getLinkStatus()`, which only ever reads
   * the legacy single-token `facebook_tokens` row. The newer Settings UI
   * connects/disconnects through this (`FacebookConnection`) model, so it
   * must report status from the same table, or a user who connected here
   * shows as "not connected" forever even though their row exists.
   */
  async getConnectionStatus(userId: string): Promise<{
    connected: boolean;
    facebookUserId: string | null;
    facebookName: string | null;
    expiresAt: Date | null;
  }> {
    const connection = await this.prisma.facebookConnection.findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { facebookUserId: true, facebookName: true, expiresAt: true },
    });

    if (!connection) {
      return {
        connected: false,
        facebookUserId: null,
        facebookName: null,
        expiresAt: null,
      };
    }

    return { connected: true, ...connection };
  }

  /**
   * Every ACTIVE Facebook connection in the caller's workspace — but only
   * for an admin. `getConnectionStatus()` above only answers "did *I*
   * personally link my Facebook," which is right for an ordinary member
   * (they shouldn't see who else in the org has linked what Facebook
   * account); an admin needs the workspace-wide view to know the team's
   * Pages are already reachable through a teammate's connection (see
   * CrmAccessService.scope() and PagePermissionService.isAllowed(), which
   * both already treat a teammate's connection as workspace-wide access
   * for everyone — this endpoint only controls who can *see the list*).
   * "Admin" here is the same test CrmAccessService.scope() uses: either
   * this org's ADMIN role, or the platform-wide UserRole.admin.
   * `FacebookConnection` has no org column (legacy MyISAM `users`, keyed
   * only by userId), so membership is resolved the same way
   * CrmAccessService.scope() does: the caller's earliest organization.
   */
  async listWorkspaceConnections(userId: string): Promise<
    Array<{
      userId: string;
      username: string;
      email: string;
      facebookUserId: string;
      facebookName: string;
      expiresAt: Date | null;
    }>
  > {
    const [membership, user] = await Promise.all([
      this.prisma.organizationMember.findFirst({
        where: { userId },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: { orgId: true, role: true },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true },
      }),
    ]);
    const isAdmin =
      !membership ||
      membership.role === 'ADMIN' ||
      user?.role === UserRole.admin;
    const memberIds =
      membership && isAdmin
        ? (
            await this.prisma.organizationMember.findMany({
              where: { orgId: membership.orgId },
              select: { userId: true },
            })
          ).map((m) => m.userId)
        : [userId];

    const connections = await this.prisma.facebookConnection.findMany({
      where: { userId: { in: memberIds }, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: {
        userId: true,
        facebookUserId: true,
        facebookName: true,
        expiresAt: true,
      },
    });
    if (connections.length === 0) return [];

    const users = await this.prisma.user.findMany({
      where: { id: { in: connections.map((c) => c.userId) } },
      select: { id: true, username: true, email: true },
    });
    const byUserId = new Map(users.map((u) => [u.id, u]));

    return connections.map((connection) => ({
      userId: connection.userId,
      username: byUserId.get(connection.userId)?.username ?? '',
      email: byUserId.get(connection.userId)?.email ?? '',
      facebookUserId: connection.facebookUserId,
      facebookName: connection.facebookName,
      expiresAt: connection.expiresAt,
    }));
  }

  async handleDeniedCallback(state: string): Promise<boolean> {
    if (!state || state.length > 512) {
      throw new BadRequestException(
        I18nContext.current()!.t('facebook.invalidOauthCallback'),
      );
    }
    const claimedState = await this.claimState(state);
    if (claimedState.alreadyCompleted) return true;

    await this.prisma.facebookOAuthState.deleteMany({
      where: { id: claimedState.id, state: claimedState.pendingHash },
    });
    return false;
  }

  buildResultRedirect(
    result: 'connected' | 'error',
    errorCode?: string,
  ): string {
    const redirect = new URL(
      this.configService.getOrThrow<string>('facebook.resultRedirectUri'),
    );
    if (result === 'connected') {
      redirect.searchParams.set('connected', 'true');
    } else {
      redirect.searchParams.set('error', errorCode ?? 'facebook_oauth_failed');
    }
    return redirect.toString();
  }

  /**
   * Claims a fresh state by rotating its stored hash instead of deleting the
   * row immediately. After a successful callback, the hash is rotated once
   * more to a completed fingerprint. This preserves one-time exchange while
   * allowing Meta's duplicate success callback to be recognized until the
   * original TTL expires, without storing the raw state or changing schema.
   */
  private async claimState(state: string): Promise<ClaimedOAuthState> {
    const now = new Date();
    const stateHash = this.hashState(state);
    const pendingHash = this.hashState(`pending:${state}`);
    const completedHash = this.hashState(`completed:${state}`);
    const stateRecord = await this.prisma.facebookOAuthState.findUnique({
      where: { state: stateHash },
    });

    if (!stateRecord) {
      const completed = await this.prisma.facebookOAuthState.findUnique({
        where: { state: completedHash },
        select: { expiresAt: true },
      });
      if (completed && completed.expiresAt > now) {
        return { alreadyCompleted: true };
      }
      throw new FacebookOAuthStateInvalidException();
    }

    if (stateRecord.expiresAt <= now) {
      throw new FacebookOAuthStateInvalidException();
    }

    const claimed = await this.prisma.facebookOAuthState.updateMany({
      where: {
        id: stateRecord.id,
        state: stateHash,
        expiresAt: { gt: now },
      },
      data: { state: pendingHash },
    });
    if (claimed.count !== 1) {
      throw new FacebookOAuthStateInvalidException();
    }

    return {
      alreadyCompleted: false,
      id: stateRecord.id,
      userId: stateRecord.userId,
      pendingHash,
      completedHash,
    };
  }

  private async markStateCompleted(
    state: Exclude<ClaimedOAuthState, { alreadyCompleted: true }>,
  ): Promise<void> {
    const completed = await this.prisma.facebookOAuthState.updateMany({
      where: { id: state.id, state: state.pendingHash },
      data: { state: state.completedHash },
    });
    if (completed.count !== 1) {
      throw new FacebookOAuthStateInvalidException();
    }
  }

  private async persistWithRetry<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // MySQL Prisma upserts may race on a shared Page; retry the whole rolled-back
    // transaction, never consume state again or repeat the external token exchange.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(work, { timeout: 20000 });
      } catch (error) {
        if (
          attempt >= 2 ||
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2002', 'P2034'].includes(error.code)
        )
          throw error;
      }
    }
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
        I18nContext.current()!.t('facebook.userAccountNoLongerAvailable'),
      );
    }
  }
}
