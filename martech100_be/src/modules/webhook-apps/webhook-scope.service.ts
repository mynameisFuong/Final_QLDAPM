import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Organization scoping for webhook apps.
 *
 * A personal app (`orgId === null`) belongs to the one user who created it and
 * only ever receives that user's own events. An organization app is managed by
 * every ADMIN of that org and receives the events of every member, so a team
 * can point one endpoint at all of its channels instead of one per staff
 * member. Role lives in `OrganizationMember`, not in the JWT, so it is checked
 * per row here rather than with a `@Roles()` guard.
 */
@Injectable()
export class WebhookScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async isAdminOf(userId: string, orgId: string): Promise<boolean> {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      select: { role: true },
    });
    return membership?.role === 'ADMIN';
  }

  async assertAdminOf(userId: string, orgId: string): Promise<void> {
    if (!(await this.isAdminOf(userId, orgId)))
      throw new ForbiddenException(
        'Chỉ quản trị viên của tổ chức mới tạo được app cho tổ chức.',
      );
  }
}
