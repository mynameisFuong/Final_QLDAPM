import { NotFoundException } from '@nestjs/common';
import { TikTokAccessService } from './tiktok-access.service';

describe('TikTok organization access', () => {
  const prisma: any = {
    organizationMember: { findMany: jest.fn() },
    user: { findMany: jest.fn() },
  };
  const service = new TikTokAccessService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findMany.mockResolvedValue([
      { id: 'admin-a' },
      { id: 'admin-b' },
    ]);
  });

  it('limits a plain member to their own TikTok accounts', async () => {
    prisma.organizationMember.findMany.mockResolvedValueOnce([]);

    await expect(service.accountWhere({ id: 'admin-a' })).resolves.toEqual({
      connectedById: 'admin-a',
    });
    expect(prisma.organizationMember.findMany).toHaveBeenCalledTimes(1);
  });

  it('limits a user with no organization to their own TikTok accounts', async () => {
    prisma.organizationMember.findMany.mockResolvedValueOnce([]);

    await expect(service.accountWhere({ id: 'admin-a' })).resolves.toEqual({
      connectedById: 'admin-a',
    });
  });

  it('lets an org admin see every member of their organization', async () => {
    prisma.organizationMember.findMany
      .mockResolvedValueOnce([{ orgId: 'org-a' }])
      .mockResolvedValueOnce([
        { userId: 'root-a' },
        { userId: 'admin-a' },
        { userId: 'admin-b' },
      ]);

    await expect(service.accountWhere({ id: 'root-a' })).resolves.toEqual({
      connectedById: { in: ['root-a', 'admin-a', 'admin-b'] },
    });
    expect(prisma.organizationMember.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { userId: 'root-a', role: 'ADMIN' },
      }),
    );
    expect(prisma.organizationMember.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { orgId: { in: ['org-a'] } } }),
    );
  });

  it('unions every org a user admins when picking visible TikTok accounts', async () => {
    prisma.organizationMember.findMany
      .mockResolvedValueOnce([{ orgId: 'org-a' }, { orgId: 'org-b' }])
      .mockResolvedValueOnce([
        { userId: 'root-a' },
        { userId: 'admin-a' },
        { userId: 'admin-b' },
      ]);

    await expect(service.accountWhere({ id: 'root-a' })).resolves.toEqual({
      connectedById: { in: ['root-a', 'admin-a', 'admin-b'] },
    });
    expect(prisma.organizationMember.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { orgId: { in: ['org-a', 'org-b'] } },
      }),
    );
  });

  it('lets an org admin select only their own connected TikTok accounts', async () => {
    prisma.organizationMember.findMany
      .mockResolvedValueOnce([{ orgId: 'org-a' }])
      .mockResolvedValueOnce([{ userId: 'root-a' }, { userId: 'admin-a' }]);

    await expect(
      service.accountWhere({ id: 'root-a' }, 'root-a'),
    ).resolves.toEqual({ connectedById: 'root-a' });
  });

  it('rejects selecting an admin from another organization', async () => {
    prisma.organizationMember.findMany
      .mockResolvedValueOnce([{ orgId: 'org-a' }])
      .mockResolvedValueOnce([{ userId: 'root-a' }, { userId: 'admin-a' }]);

    await expect(
      service.accountWhere({ id: 'root-a' }, 'admin-other'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
