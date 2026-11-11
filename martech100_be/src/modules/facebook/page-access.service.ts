import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PageAccessRequestStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { ApprovePageAccessRequestDto } from './dto/admin-page-access.dto';
import { I18nContext } from 'nestjs-i18n';

export const DEFAULT_PAGE_PERMISSIONS = Object.freeze({
  canView: true,
  canCreatePost: false,
  canReplyComment: false,
  canReplyMessage: false,
  canViewAnalytics: false,
});

const PAGE_ACCESS_TRANSITIONS: Readonly<
  Record<PageAccessRequestStatus, readonly PageAccessRequestStatus[]>
> = {
  PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: [],
};

@Injectable()
export class PageAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crmAccess: CrmAccessService,
  ) {}

  async getAvailablePages(userId: string) {
    const pages = await this.prisma.facebookPageResource.findMany({
      where: {
        connections: {
          some: {
            connection: { userId, status: 'ACTIVE' },
            status: { not: 'REVOKED' },
          },
        },
      },
      include: {
        connections: {
          where: { connection: { userId, status: 'ACTIVE' } },
          select: {
            status: true,
            tokenExpiresAt: true,
            connection: { select: { expiresAt: true } },
          },
        },
        accessRequests: {
          where: { userId },
          orderBy: { requestedAt: 'desc' },
          take: 1,
          select: { status: true },
        },
        permissions: {
          where: { userId },
          select: { id: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    // Only an admin (org-wide or platform-wide — CrmAccessService.isAdmin())
    // gets a Page auto-approved by merely owning the Facebook connection
    // that surfaced it; a plain member still goes through the
    // request/approve flow even for a Page they personally connected —
    // connecting it is not the same as being allowed to see its inbox.
    const isAdmin = await this.crmAccess.isAdmin(userId);

    return pages.map((page) => {
      return {
        internalPageId: page.id,
        facebookPageId: page.facebookPageId,
        name: page.name,
        category: page.category,
        pictureUrl: page.pictureUrl,
        accessRequestStatus: page.accessRequests[0]?.status ?? null,
        permissionStatus:
          isAdmin || page.permissions.length > 0
            ? 'APPROVED'
            : 'NOT_APPROVED',
        credentialStatus: page.connections.some(
          (connection) =>
            connection.status === 'ACTIVE' &&
            (!connection.tokenExpiresAt ||
              connection.tokenExpiresAt > new Date()) &&
            (!connection.connection.expiresAt ||
              connection.connection.expiresAt > new Date()),
        )
          ? 'AVAILABLE'
          : 'UNAVAILABLE',
      };
    });
  }

  /**
   * How many Facebook pages are genuinely connected right now, across
   * *everyone* — not scoped to one user's own `FacebookConnection`, unlike
   * `getAvailablePages`/`getMyApprovedPages`. Facebook connections have no
   * organization link yet (`FacebookConnection` is keyed only on `userId`),
   * so this is the closest "is Facebook connected" signal available for a
   * shared view like the Platform Hub — a team's pages are usually OAuth'd
   * once by whoever set it up, not by every member individually.
   */
  async countConnectedPages(): Promise<number> {
    const pages = await this.prisma.facebookPageResource.findMany({
      where: {
        connections: {
          some: {
            status: { not: 'REVOKED' },
            connection: { status: 'ACTIVE' },
          },
        },
      },
      select: {
        connections: {
          where: { connection: { status: 'ACTIVE' } },
          select: {
            status: true,
            tokenExpiresAt: true,
            connection: { select: { expiresAt: true } },
          },
        },
      },
    });
    return pages.filter((page) =>
      page.connections.some(
        (connection) =>
          connection.status === 'ACTIVE' &&
          (!connection.tokenExpiresAt ||
            connection.tokenExpiresAt > new Date()) &&
          (!connection.connection.expiresAt ||
            connection.connection.expiresAt > new Date()),
      ),
    ).length;
  }

  async requestAccess(userId: string, pageIds: string[]) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true },
        });
        if (!user) {
          throw new NotFoundException(
            I18nContext.current()!.t('facebook.userNotFound'),
          );
        }

        const pages = await tx.facebookPageResource.findMany({
          where: {
            id: { in: pageIds },
            connections: {
              some: {
                connection: { userId, status: 'ACTIVE' },
                status: { not: 'REVOKED' },
              },
            },
          },
          select: { id: true },
        });
        if (pages.length !== pageIds.length) {
          throw new ForbiddenException(
            I18nContext.current()!.t(
              'facebook.pagesNotAvailableThroughConnections',
            ),
          );
        }

        const [permissions, pending] = await Promise.all([
          tx.userPagePermission.findMany({
            where: { userId, pageId: { in: pageIds } },
            select: { pageId: true },
          }),
          tx.pageAccessRequest.findMany({
            where: {
              userId,
              pageId: { in: pageIds },
              status: 'PENDING',
            },
            select: { pageId: true },
          }),
        ]);
        const permissionPageIds = new Set(
          permissions.map((item) => item.pageId),
        );
        const pendingPageIds = new Set(pending.map((item) => item.pageId));
        const createPageIds = pageIds.filter(
          (pageId) =>
            !permissionPageIds.has(pageId) && !pendingPageIds.has(pageId),
        );
        const created = await Promise.all(
          createPageIds.map((pageId) =>
            tx.pageAccessRequest.create({
              data: { userId, pageId },
              select: {
                id: true,
                pageId: true,
                status: true,
                requestedAt: true,
              },
            }),
          ),
        );
        return {
          created: created.map((request) => ({
            requestId: request.id,
            pageId: request.pageId,
            status: request.status,
            requestedAt: request.requestedAt,
          })),
          skipped: pageIds
            .filter((pageId) => !createPageIds.includes(pageId))
            .map((pageId) => ({
              pageId,
              reason: permissionPageIds.has(pageId)
                ? 'ALREADY_APPROVED'
                : 'ALREADY_PENDING',
            })),
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2034'].includes(error.code)
      ) {
        throw new ConflictException(
          I18nContext.current()!.t('facebook.accessRequestConflict'),
        );
      }
      throw error;
    }
  }

  async getMyRequests(userId: string) {
    const requests = await this.prisma.pageAccessRequest.findMany({
      where: { userId },
      select: {
        id: true,
        status: true,
        requestedAt: true,
        reviewedAt: true,
        page: {
          select: {
            id: true,
            facebookPageId: true,
            name: true,
            category: true,
            pictureUrl: true,
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
    });
    return requests.map(({ id, ...request }) => ({
      requestId: id,
      ...request,
    }));
  }

  async listRequests(
    status: PageAccessRequestStatus | undefined,
    page: number,
    limit: number,
  ) {
    const where: Prisma.PageAccessRequestWhereInput = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.pageAccessRequest.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          userId: true,
          reviewedBy: true,
          status: true,
          requestedAt: true,
          reviewedAt: true,
          page: {
            select: {
              id: true,
              facebookPageId: true,
              name: true,
              category: true,
              pictureUrl: true,
            },
          },
        },
        orderBy: { requestedAt: 'desc' },
      }),
      this.prisma.pageAccessRequest.count({ where }),
    ]);
    const userIds = [
      ...new Set(
        items.flatMap((item) =>
          item.reviewedBy ? [item.userId, item.reviewedBy] : [item.userId],
        ),
      ),
    ];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true, email: true },
    });
    const usersById = new Map(users.map((user) => [user.id, user]));
    return {
      items: items.map(({ id, userId, reviewedBy, ...request }) => {
        const reviewer = reviewedBy ? usersById.get(reviewedBy) : undefined;
        return {
          requestId: id,
          ...request,
          user: usersById.get(userId) ?? null,
          reviewer: reviewer
            ? { id: reviewer.id, username: reviewer.username }
            : null,
        };
      }),
      total,
      page,
      limit,
    };
  }

  async approve(
    requestId: string,
    reviewerId: string,
    dto: ApprovePageAccessRequestDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.pageAccessRequest.findUnique({
        where: { id: requestId },
      });
      if (!request) {
        throw new NotFoundException(
          I18nContext.current()!.t('facebook.accessRequestNotFound'),
        );
      }
      this.assertTransition(request.status, 'APPROVED');
      await this.assertUsersExist(tx, [request.userId, reviewerId]);
      const claimed = await tx.pageAccessRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: 'APPROVED',
          reviewedAt: new Date(),
          reviewedBy: reviewerId,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          I18nContext.current()!.t('facebook.accessRequestAlreadyReviewed'),
        );
      }
      const permissions = {
        canView: dto.canView ?? DEFAULT_PAGE_PERMISSIONS.canView,
        canCreatePost: dto.canCreatePost ?? false,
        canReplyComment: dto.canReplyComment ?? false,
        canReplyMessage: dto.canReplyMessage ?? false,
        canViewAnalytics: dto.canViewAnalytics ?? false,
      };
      const permission = await tx.userPagePermission.upsert({
        where: {
          userId_pageId: { userId: request.userId, pageId: request.pageId },
        },
        create: {
          userId: request.userId,
          pageId: request.pageId,
          ...permissions,
        },
        update: permissions,
      });
      return {
        requestId,
        status: 'APPROVED' as const,
        permission: {
          canView: permission.canView,
          canCreatePost: permission.canCreatePost,
          canReplyComment: permission.canReplyComment,
          canReplyMessage: permission.canReplyMessage,
          canViewAnalytics: permission.canViewAnalytics,
        },
      };
    });
  }

  async updatePermissions(requestId: string, dto: ApprovePageAccessRequestDto) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.pageAccessRequest.findUnique({
        where: { id: requestId },
      });
      if (!request) {
        throw new NotFoundException(
          I18nContext.current()!.t('facebook.accessRequestNotFound'),
        );
      }
      if (request.status !== 'APPROVED') {
        throw new ConflictException(
          I18nContext.current()!.t('facebook.accessRequestNotApproved'),
        );
      }

      const existing = await tx.userPagePermission.findUnique({
        where: {
          userId_pageId: {
            userId: request.userId,
            pageId: request.pageId,
          },
        },
      });
      if (!existing) {
        throw new NotFoundException(
          I18nContext.current()!.t('facebook.pagePermissionNotFound'),
        );
      }

      const permission = await tx.userPagePermission.update({
        where: {
          userId_pageId: {
            userId: request.userId,
            pageId: request.pageId,
          },
        },
        data: {
          canView: dto.canView ?? existing.canView,
          canCreatePost: dto.canCreatePost ?? existing.canCreatePost,
          canReplyComment: dto.canReplyComment ?? existing.canReplyComment,
          canReplyMessage: dto.canReplyMessage ?? existing.canReplyMessage,
          canViewAnalytics: dto.canViewAnalytics ?? existing.canViewAnalytics,
        },
      });

      return {
        requestId: request.id,
        status: request.status,
        permission: {
          canView: permission.canView,
          canCreatePost: permission.canCreatePost,
          canReplyComment: permission.canReplyComment,
          canReplyMessage: permission.canReplyMessage,
          canViewAnalytics: permission.canViewAnalytics,
        },
      };
    });
  }

  async reject(requestId: string, reviewerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.pageAccessRequest.findUnique({
        where: { id: requestId },
        select: { status: true, userId: true },
      });
      if (!request) {
        throw new NotFoundException(
          I18nContext.current()!.t('facebook.accessRequestNotFound'),
        );
      }
      this.assertTransition(request.status, 'REJECTED');
      await this.assertUsersExist(tx, [request.userId, reviewerId]);
      const rejected = await tx.pageAccessRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          reviewedAt: new Date(),
          reviewedBy: reviewerId,
        },
      });
      if (rejected.count !== 1) {
        throw new ConflictException(
          I18nContext.current()!.t('facebook.accessRequestAlreadyReviewed'),
        );
      }
      return { requestId, status: 'REJECTED' as const };
    });
  }

  async getMyApprovedPages(userId: string) {
    const permissions = await this.prisma.userPagePermission.findMany({
      where: { userId },
      include: { page: true },
      orderBy: { page: { name: 'asc' } },
    });
    return permissions.map((permission) => ({
      id: permission.page.id,
      facebookPageId: permission.page.facebookPageId,
      name: permission.page.name,
      category: permission.page.category,
      pictureUrl: permission.page.pictureUrl,
      permissions: {
        canView: permission.canView,
        canCreatePost: permission.canCreatePost,
        canReplyComment: permission.canReplyComment,
        canReplyMessage: permission.canReplyMessage,
        canViewAnalytics: permission.canViewAnalytics,
      },
    }));
  }

  /**
   * Page-wide kill switch — flips `FacebookPage.isActive`, which
   * `PagePermissionService`/`InboxSyncService.sendMessage` read to block
   * every action on the Page (post, send message, reply comment...)
   * regardless of anyone's individual `UserPagePermission`.
   */
  async setPageActive(userId: string, pageId: string, isActive: boolean) {
    await this.assertCanManagePage(userId, pageId);

    const resource = await this.prisma.facebookPageResource.findUnique({
      where: { id: pageId },
      select: { facebookPageId: true },
    });
    if (!resource) {
      throw new NotFoundException(
        I18nContext.current()!.t('facebook.pageNotFound'),
      );
    }

    const page = await this.prisma.facebookPage.update({
      where: { pageId: resource.facebookPageId },
      data: { isActive },
      select: { id: true, pageId: true, pageName: true, isActive: true },
    });
    return page;
  }

  /**
   * Only a system admin, or an org admin who owns the Facebook connection
   * that surfaced this Page — same ownership rule as
   * `PagePermissionService.isAllowed()` — may flip the kill switch.
   */
  private async assertCanManagePage(
    userId: string,
    pageId: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role === UserRole.admin) return;

    if (await this.crmAccess.isAdmin(userId)) {
      const ownsPageConnection =
        await this.prisma.facebookPageAccessConnection.findFirst({
          where: {
            pageId,
            status: { not: 'REVOKED' },
            connection: { userId, status: 'ACTIVE' },
          },
          select: { id: true },
        });
      if (ownsPageConnection) return;
    }

    throw new ForbiddenException(
      I18nContext.current()!.t('facebook.noPermissionOnPage'),
    );
  }

  private assertTransition(
    current: PageAccessRequestStatus,
    target: PageAccessRequestStatus,
  ): void {
    if (!PAGE_ACCESS_TRANSITIONS[current].includes(target)) {
      throw new ConflictException(
        I18nContext.current()!.t('facebook.accessRequestInvalidTransition', {
          args: { current: current, target: target },
        }),
      );
    }
  }

  private async assertUsersExist(
    tx: Prisma.TransactionClient,
    userIds: string[],
  ): Promise<void> {
    const uniqueUserIds = [...new Set(userIds)];
    const users = await tx.user.findMany({
      where: { id: { in: uniqueUserIds } },
      select: { id: true },
    });
    if (users.length !== uniqueUserIds.length) {
      throw new NotFoundException(
        I18nContext.current()!.t('facebook.userNotFound'),
      );
    }
  }
}
