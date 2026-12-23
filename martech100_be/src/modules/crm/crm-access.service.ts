import { channelScope } from '../../common/channel-scope';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { I18nContext } from 'nestjs-i18n';

export interface CrmScope {
  userId: string;
  scopeKey: string;
  orgId?: string;
  requireSourceAssignment?: boolean;
  admin: boolean;
  pageIds: string[];
  zaloIds: string[];
  zaloOwnIds: Record<string, string | null>;
}

@Injectable()
export class CrmAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Admin here means either org-wide (this org's `OrganizationMember.role`)
   * or platform-wide (`User.role`) — the one test every admin bypass in this
   * module and in PagePermissionService/PageAccessService shares. A plain
   * member must still go through the UserPagePermission request/approve
   * flow for every Page: owning the Facebook connection that surfaced a
   * Page is not, by itself, a grant — only an admin's connections count
   * toward their org's page visibility for free.
   */
  async isAdmin(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
    membership?: { role: string } | null,
  ): Promise<boolean> {
    const channel = channelScope.getStore();
    if (channel) return channel.platform === 'facebook' && channel.owner === userId;
    if (membership === undefined) {
      membership = await db.organizationMember.findFirst({
        where: { userId },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: { role: true },
      });
    }
    if (!membership || membership.role === 'ADMIN') return true;
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return user?.role === UserRole.admin;
  }

  async scope(
    userId: string,
    db: Prisma.TransactionClient = this.prisma,
    orgId?: string,
    requireSourceAssignment = false,
  ): Promise<CrmScope> {
    const channel = channelScope.getStore();
    if (channel) orgId = channel.orgId;
    // CRM has one implicit workspace: keep the earliest membership when a
    // user joins additional organizations. Never combine their roles/accounts.
    const membership =
      orgId !== undefined
        ? await db.organizationMember.findUnique({
            where: { orgId_userId: { orgId, userId } },
            select: { orgId: true, role: true },
          })
        : await db.organizationMember.findFirst({
            where: { userId },
            orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
            select: { orgId: true, role: true },
          });
    if (orgId !== undefined && !membership)
      throw new ForbiddenException('Assignee is not in this organization');
    const admin = !requireSourceAssignment
      ? await this.isAdmin(userId, db, membership)
      : membership?.role === 'ADMIN';
    const owners =
      membership && admin && !channel
        ? (
            await db.organizationMember.findMany({
              where: { orgId: membership.orgId },
              select: { userId: true },
            })
          ).map((m) => m.userId)
        : [userId];
    const [permissions, connectedPages, accounts] = await Promise.all([
      // Same org-admin expansion as the Zalo accounts below: an org admin's
      // page visibility is the UNION of what every member of their org has
      // been granted, not just their own UserPagePermission rows.
      db.userPagePermission.findMany({
        where: { userId: { in: owners }, canView: true },
        select: { page: { select: { facebookPageId: true } } },
      }),
      // Pages reachable only through someone's own Facebook connection,
      // with no UserPagePermission grant, count toward visibility solely
      // for an admin's org-wide view — a plain member still needs an
      // admin-approved permission row even for a Page they personally
      // connected; connecting a Page is not the same as being allowed to
      // see its inbox.
      admin
        ? db.facebookPageAccessConnection.findMany({
            where: {
              status: { not: 'REVOKED' },
              connection: { userId: { in: owners }, status: 'ACTIVE' },
            },
            select: { page: { select: { facebookPageId: true } } },
          })
        : Promise.resolve([]),
      db.zaloPersonalConnection.findMany({
        where: { userId: { in: owners } },
        select: { id: true, externalUserId: true },
      }),
    ]);
    const facebookPageIds = Array.from(
      new Set(
        [...permissions, ...connectedPages].map((p) => p.page.facebookPageId),
      ),
    );
    const pages = await db.facebookPage.findMany({
      where: { pageId: { in: facebookPageIds } },
      select: { id: true },
    });
    const assignments = !requireSourceAssignment
      ? undefined
      : await db.mcpOrganizationSource.findMany({
          where: { orgId, kind: { in: ['FACEBOOK_PAGE', 'ZALO_ACCOUNT'] } },
          select: { kind: true, sourceId: true },
        });
    const allowed = (kind: string, id: string) =>
      assignments === undefined ||
      assignments.some((row) => row.kind === kind && row.sourceId === id);
    const allowedAccounts = accounts.filter((account) =>
      allowed('ZALO_ACCOUNT', account.id),
    );
    return {
      userId,
      scopeKey: membership ? `org:${membership.orgId}` : `user:${userId}`,
      orgId: membership?.orgId,
      ...(requireSourceAssignment ? { requireSourceAssignment: true } : {}),
      admin,
      pageIds: pages
        .filter((p) => allowed('FACEBOOK_PAGE', p.id))
        .map((p) => p.id),
      zaloIds: allowedAccounts.map((a) => a.id),
      zaloOwnIds: Object.fromEntries(
        allowedAccounts.map((a) => [a.id, a.externalUserId]),
      ),
    };
  }

  identityWhere(scope: CrmScope): Prisma.CrmIdentityWhereInput {
    return {
      scopeKey: scope.scopeKey,
      OR: [
        { channel: 'FACEBOOK', accountId: { in: scope.pageIds } },
        { channel: 'ZALO', accountId: { in: scope.zaloIds } },
      ],
    };
  }

  profileWhere(scope: CrmScope): Prisma.CrmProfileWhereInput {
    return {
      scopeKey: scope.scopeKey,
      // A linked profile is visible only with access to ALL its source accounts.
      identities: { every: this.identityWhere(scope) },
      AND: [
        {
          OR: [
            { identities: { some: this.identityWhere(scope) } },
            { source: 'MANUAL', identities: { none: {} } },
          ],
        },
      ],
      ...(!scope.admin
        ? {
            OR: [
              { assignedTo: scope.userId },
              { assignedTo: null, createdBy: scope.userId },
            ],
          }
        : {}),
    };
  }

  assertSource(
    scope: CrmScope,
    channel: 'FACEBOOK' | 'ZALO',
    accountId: string,
  ) {
    if (
      !(channel === 'FACEBOOK' ? scope.pageIds : scope.zaloIds).includes(
        accountId,
      )
    )
      throw new ForbiddenException(
        I18nContext.current()!.t('crm.sourceAccountNotAccessible'),
      );
  }

  async canViewFacebookConversation(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { pageId: true },
    });
    if (!conversation) return false;
    // Reuse scope() rather than re-checking this user's own
    // UserPagePermission row directly: an org admin's visibility is the
    // UNION across their org (see scope() above), and this gate backs the
    // realtime SSE stream, which must agree with what listConversations()
    // already shows them — otherwise new messages silently stop arriving
    // live on exactly the pages an admin sees only via a teammate's grant.
    const scope = await this.scope(userId);
    return scope.pageIds.includes(conversation.pageId);
  }

  async assertFacebookReply(
    userId: string,
    facebookPageId: string,
    orgId?: string,
  ) {
    const orgScope =
      orgId === undefined
        ? undefined
        : await this.scope(userId, undefined, orgId, true);
    if (orgScope) {
      const page = await this.prisma.facebookPage.findFirst({
        where: { pageId: facebookPageId, id: { in: orgScope.pageIds } },
        select: { id: true },
      });
      if (!page) throw new ForbiddenException();
    }
    const granted = await this.prisma.userPagePermission.count({
      where: {
        userId,
        canView: true,
        canReplyMessage: true,
        page: { facebookPageId },
      },
    });
    if (granted) return;

    // An explicit grant is missing — only an admin falls back to owning the
    // Facebook connection that surfaced this Page (see scope() above); a
    // plain member still needs canReplyMessage approved on their own row.
    const admin = orgScope?.admin ?? (await this.isAdmin(userId));
    const owned =
      admin &&
      (await this.prisma.facebookPageAccessConnection.count({
        where: {
          status: { not: 'REVOKED' },
          page: { facebookPageId },
          connection: { userId, status: 'ACTIVE' },
        },
      }));
    if (!owned)
      throw new ForbiddenException(
        I18nContext.current()!.t('crm.pageReplyPermissionRequired'),
      );
  }
}
