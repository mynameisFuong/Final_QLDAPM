import { channelScope } from '../../common/channel-scope';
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
    const scope = channelScope.getStore();
    if (scope) return { id: { in: scope.ids }, connectedById: scope.owner };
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
        OR: [{ orgId }, { orgId: null }],
        id: { in: sources.map((source) => source.sourceId) },
        connectedById: {
          in: owners
            .map((owner) => owner.userId)
            .filter((id) => !requestedAdminId || requestedAdminId === id),
        },
      };
    }

    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId: actor.id },
      select: { orgId: true, role: true },
    });
    const ownOrShared: Prisma.TikTokAccountWhereInput[] = [];
    if (!requestedAdminId || requestedAdminId === actor.id) {
      ownOrShared.push({ connectedById: actor.id, orgId: null });
    }
    const adminOrgIds = memberships
      .filter((m) => m.role === OrganizationMemberRole.ADMIN)
      .map((m) => m.orgId);
    const owners = adminOrgIds.length
      ? await this.prisma.organizationMember.findMany({
          where: {
            orgId: { in: adminOrgIds },
            ...(requestedAdminId ? { userId: requestedAdminId } : {}),
          },
          select: { orgId: true, userId: true },
        })
      : [];
    // Keep each owner paired with the specific organization they joined.
    for (const { orgId, role } of memberships) {
      if (role === OrganizationMemberRole.ADMIN) {
        const ids = owners
          .filter((m) => m.orgId === orgId)
          .map((m) => m.userId);
        if (ids.length) ownOrShared.push({ orgId, connectedById: { in: ids } });
      } else if (!requestedAdminId || requestedAdminId === actor.id) {
        ownOrShared.push({ orgId, connectedById: actor.id });
      }
    }
    if (!ownOrShared.length)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.adminNotInYourOrg'),
      );
    return { OR: ownOrShared };
  }
}
