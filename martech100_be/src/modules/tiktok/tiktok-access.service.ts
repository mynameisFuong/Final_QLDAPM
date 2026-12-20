import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrganizationMemberRole, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { I18nContext } from 'nestjs-i18n';

/** Resolves TikTok ownership inside the current user's organization tenant. */
@Injectable()
export class TikTokAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async accountWhere(
    actor?: Pick<AuthenticatedUser, 'id' | 'delegated'>,
    requestedAdminId?: string,
  ): Promise<Prisma.TikTokAccountWhereInput> {
    // Internal cron/sync callers intentionally operate across all tenants.
    if (!actor) return {};

    if (actor.delegated) {
      const orgId = actor.delegated.orgId;
      if (!orgId) throw new ForbiddenException();
      const membership = await this.prisma.organizationMember.findUnique({
        where: { orgId_userId: { orgId, userId: actor.id } },
        select: { role: true },
      });
      if (!membership) throw new ForbiddenException();
      const sources = await this.prisma.mcpOrganizationSource.findMany({
        where: { orgId, kind: 'TIKTOK_ACCOUNT' },
        select: { sourceId: true },
      });
      const owners =
        membership.role === 'ADMIN'
          ? await this.prisma.organizationMember.findMany({
              where: { orgId },
              select: { userId: true },
            })
          : [{ userId: actor.id }];
      return {
        id: { in: sources.map((source) => source.sourceId) },
        connectedById: {
          in: owners
            .map((owner) => owner.userId)
            .filter((id) => !requestedAdminId || requestedAdminId === id),
        },
      };
    }

    // Only an org-level ADMIN sees the whole organization's TikTok accounts;
    // everyone else (including a MEMBER of an org) only ever sees their own.
    // A user can now admin several orgs — union every org they admin rather
    // than picking just one, since there's no per-request "active org" here.
    const adminMemberships = await this.prisma.organizationMember.findMany({
      where: { userId: actor.id, role: OrganizationMemberRole.ADMIN },
      select: { orgId: true },
    });
    if (adminMemberships.length === 0) {
      return { connectedById: actor.id };
    }

    const memberships = await this.prisma.organizationMember.findMany({
      where: {
        orgId: { in: adminMemberships.map((membership) => membership.orgId) },
      },
      select: { userId: true },
    });
    const memberIds = [
      ...new Set(memberships.map((membership) => membership.userId)),
    ];
    const admins = await this.prisma.user.findMany({
      where: { id: { in: memberIds }, role: 'admin' },
      select: { id: true },
    });
    const visibleIds = [actor.id, ...admins.map((admin) => admin.id)];

    if (requestedAdminId) {
      if (requestedAdminId === actor.id) return { connectedById: actor.id };
      if (!admins.some((admin) => admin.id === requestedAdminId))
        throw new NotFoundException(
          I18nContext.current()!.t('tiktok.adminNotInYourOrg'),
        );
      return { connectedById: requestedAdminId };
    }
    return { connectedById: { in: visibleIds } };
  }
}
