import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { PageAction, PagePermissionService } from './page-permission.service';

// The service formats its refusals through nestjs-i18n, which has no request
// context in a unit test.
jest.mock('nestjs-i18n', () => ({
  I18nContext: { current: () => ({ t: (key: string) => key }) },
}));

describe('PagePermissionService', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    facebookPageAccessConnection: { findFirst: jest.fn() },
    userPagePermission: { findUnique: jest.fn() },
    facebookPageResource: { findUnique: jest.fn() },
    facebookPage: { findUnique: jest.fn() },
  };
  const crmAccess = { isAdmin: jest.fn().mockResolvedValue(false) };
  const service = new PagePermissionService(
    prisma as unknown as PrismaService,
    crmAccess as unknown as CrmAccessService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ role: 'member' });
    prisma.facebookPageAccessConnection.findFirst.mockResolvedValue(null);
    prisma.facebookPageResource.findUnique.mockResolvedValue({
      facebookPageId: 'fb-page-a',
    });
    prisma.facebookPage.findUnique.mockResolvedValue({ isActive: true });
    crmAccess.isAdmin.mockResolvedValue(false);
  });

  it('defaults to deny when no permission record exists', async () => {
    prisma.userPagePermission.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.VIEW_PAGE),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies when the requested action flag is false', async () => {
    prisma.userPagePermission.findUnique.mockResolvedValueOnce({
      canCreatePost: false,
    });
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.CREATE_POST),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows creating a post when canCreatePost is true', async () => {
    prisma.userPagePermission.findUnique.mockResolvedValueOnce({
      canCreatePost: true,
    });
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.CREATE_POST),
    ).resolves.toBeUndefined();
  });

  it('allows only the action enabled for that user and Page', async () => {
    prisma.userPagePermission.findUnique.mockResolvedValueOnce({
      canReplyComment: true,
    });
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.REPLY_COMMENT),
    ).resolves.toBeUndefined();
  });

  it('allows any action for a global admin, without a permission record', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ role: 'admin' });
    await expect(
      service.assertAllowed('admin-a', 'page-a', PageAction.CREATE_POST),
    ).resolves.toBeUndefined();
    expect(prisma.userPagePermission.findUnique).not.toHaveBeenCalled();
  });

  it('denies a plain member who owns the connection but has no permission record', async () => {
    // Not admin (the beforeEach default), so connection ownership is never
    // even checked — this must deny without querying it.
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.REPLY_MESSAGE),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.facebookPageAccessConnection.findFirst).not.toHaveBeenCalled();
  });

  it('allows any action for an admin who owns the connection, without a permission record', async () => {
    crmAccess.isAdmin.mockResolvedValueOnce(true);
    prisma.facebookPageAccessConnection.findFirst.mockResolvedValueOnce({
      id: 'link-a',
    });
    await expect(
      service.assertAllowed('admin-a', 'page-a', PageAction.REPLY_MESSAGE),
    ).resolves.toBeUndefined();
  });

  it('still denies an admin without the connection or a permission record', async () => {
    crmAccess.isAdmin.mockResolvedValueOnce(true);
    await expect(
      service.assertAllowed('admin-a', 'page-a', PageAction.REPLY_MESSAGE),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies every action once the Page is deactivated, even for a global admin', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ role: 'admin' });
    prisma.facebookPage.findUnique.mockResolvedValueOnce({ isActive: false });
    await expect(
      service.assertAllowed('admin-a', 'page-a', PageAction.CREATE_POST),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('is not blocked by the kill switch when the Page resource is unknown', async () => {
    prisma.facebookPageResource.findUnique.mockResolvedValueOnce(null);
    prisma.userPagePermission.findUnique.mockResolvedValueOnce({
      canCreatePost: true,
    });
    await expect(
      service.assertAllowed('user-a', 'page-a', PageAction.CREATE_POST),
    ).resolves.toBeUndefined();
  });
});
