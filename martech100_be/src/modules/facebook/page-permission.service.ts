import { channelScope } from '../../common/channel-scope';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { I18nContext } from 'nestjs-i18n';

export enum PageAction {
  VIEW_PAGE = 'VIEW_PAGE',
  CREATE_POST = 'CREATE_POST',
  REPLY_COMMENT = 'REPLY_COMMENT',
  REPLY_MESSAGE = 'REPLY_MESSAGE',
  VIEW_ANALYTICS = 'VIEW_ANALYTICS',
}

const ACTION_FIELDS = {
  [PageAction.VIEW_PAGE]: 'canView',
  [PageAction.CREATE_POST]: 'canCreatePost',
  [PageAction.REPLY_COMMENT]: 'canReplyComment',
  [PageAction.REPLY_MESSAGE]: 'canReplyMessage',
  [PageAction.VIEW_ANALYTICS]: 'canViewAnalytics',
} as const;

@Injectable()
export class PagePermissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crmAccess: CrmAccessService,
  ) {}

  async isAllowed(
    userId: string,
    pageId: string,
    action: PageAction,
  ): Promise<boolean> {
    // Page-wide kill switch: once a Page is deactivated, every action is
    // blocked for everyone — including admins — until it's reactivated.
    const channel = channelScope.getStore();
    if (channel && !channel.resources?.includes(pageId)) return false;
    if (!(await this.isPageActive(pageId))) return false;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role === UserRole.admin) return true;

    const permission = await this.prisma.userPagePermission.findUnique({
      where: { userId_pageId: { userId, pageId } },
    });
    if (permission?.[ACTION_FIELDS[action]] === true) return true;

    // No explicit grant — only an org admin falls back to owning the
    // connection that surfaced this Page (same rule CrmAccessService.scope()
    // uses for inbox visibility); a plain member still needs the action
    // approved on their own UserPagePermission row.
    if (!(await this.crmAccess.isAdmin(userId))) return false;
    const ownsPageConnection =
      await this.prisma.facebookPageAccessConnection.findFirst({
        where: {
          pageId,
          status: { not: 'REVOKED' },
          connection: { userId, status: 'ACTIVE' },
        },
        select: { id: true },
      });
    return ownsPageConnection !== null;
  }

  /**
   * `pageId` here is a `FacebookPageResource.id`; the kill switch itself
   * lives on `FacebookPage.isActive`, the sync-oriented record for the same
   * real-world Page, joined through its shared `facebookPageId`/`pageId`.
   * An unknown resource id is left to whatever lookup the caller does next
   * (e.g. a 404) rather than blocked here.
   */
  private async isPageActive(pageId: string): Promise<boolean> {
    const resource = await this.prisma.facebookPageResource.findUnique({
      where: { id: pageId },
      select: { facebookPageId: true },
    });
    if (!resource) return true;

    const page = await this.prisma.facebookPage.findUnique({
      where: { pageId: resource.facebookPageId },
      select: { isActive: true },
    });
    return page?.isActive ?? true;
  }

  async assertAllowed(
    userId: string,
    pageId: string,
    action: PageAction,
  ): Promise<void> {
    if (!(await this.isAllowed(userId, pageId, action))) {
      throw new ForbiddenException(
        I18nContext.current()!.t('facebook.noPermissionOnPage'),
      );
    }
  }
}
