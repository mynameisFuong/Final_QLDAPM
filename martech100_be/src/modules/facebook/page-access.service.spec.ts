import { Prisma } from '@prisma/client';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from '../crm/crm-access.service';
import { PageAccessService } from './page-access.service';

// The service formats its refusals through nestjs-i18n, which has no request
// context in a unit test.
jest.mock('nestjs-i18n', () => ({
  I18nContext: { current: () => ({ t: (key: string) => key }) },
}));

describe('PageAccessService', () => {
  const prisma = {
    $transaction: jest.fn(),
    facebookPageResource: { findMany: jest.fn(), findUnique: jest.fn() },
    facebookPageAccessConnection: { findFirst: jest.fn() },
    facebookPage: { update: jest.fn() },
    pageAccessRequest: { findMany: jest.fn() },
    userPagePermission: { findMany: jest.fn() },
    user: { findMany: jest.fn(), findUnique: jest.fn() },
  };
  const crmAccess = { isAdmin: jest.fn().mockResolvedValue(false) };
  let service: PageAccessService;

  beforeEach(() => {
    jest.clearAllMocks();
    crmAccess.isAdmin.mockResolvedValue(false);
    service = new PageAccessService(
      prisma as unknown as PrismaService,
      crmAccess as unknown as CrmAccessService,
    );
  });

  it('rejects a Page not related to an active Facebook connection', async () => {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-a' }) },
      facebookPageResource: { findMany: jest.fn().mockResolvedValue([]) },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(
      service.requestAccess('user-a', ['page-a']),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns available Page metadata without any credential fields', async () => {
    prisma.facebookPageResource.findMany.mockResolvedValueOnce([
      {
        id: 'page-a',
        facebookPageId: 'fb-page-a',
        name: 'Page A',
        category: 'Business',
        pictureUrl: null,
        connections: [
          {
            status: 'ACTIVE',
            tokenExpiresAt: null,
            connection: { expiresAt: null },
            pageTokenEncrypted: 'must-not-leak',
          },
        ],
        accessRequests: [{ status: 'PENDING' }],
        permissions: [],
      },
    ]);
    const result = await service.getAvailablePages('user-a');
    const serialized = JSON.stringify(result);
    expect(serialized).not.toMatch(/token|ciphertext|appSecret/i);
    expect(result[0]).toEqual(
      expect.objectContaining({
        internalPageId: 'page-a',
        accessRequestStatus: 'PENDING',
      }),
    );
  });

  it('does not auto-approve a plain member merely for owning the connection', async () => {
    prisma.facebookPageResource.findMany.mockResolvedValueOnce([
      {
        id: 'page-a',
        facebookPageId: 'fb-page-a',
        name: 'Page A',
        category: null,
        pictureUrl: null,
        connections: [
          {
            status: 'ACTIVE',
            tokenExpiresAt: null,
            connection: { expiresAt: null },
          },
        ],
        accessRequests: [],
        permissions: [],
      },
    ]);
    const result = await service.getAvailablePages('user-a');
    expect(result[0].permissionStatus).toBe('NOT_APPROVED');
  });

  it('marks every Page approved for an admin, even without owning the connection', async () => {
    crmAccess.isAdmin.mockResolvedValueOnce(true);
    prisma.facebookPageResource.findMany.mockResolvedValueOnce([
      {
        id: 'page-a',
        facebookPageId: 'fb-page-a',
        name: 'Page A',
        category: null,
        pictureUrl: null,
        connections: [],
        accessRequests: [],
        permissions: [],
      },
    ]);
    const result = await service.getAvailablePages('admin-a');
    expect(result[0].permissionStatus).toBe('APPROVED');
    expect(crmAccess.isAdmin).toHaveBeenCalledWith('admin-a');
  });

  it('scopes request history to the authenticated user', async () => {
    prisma.pageAccessRequest.findMany.mockResolvedValueOnce([]);
    await service.getMyRequests('user-a');
    expect(prisma.pageAccessRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-a' } }),
    );
  });

  it('prevents redundant requests when pending or already approved', async () => {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-a' }) },
      facebookPageResource: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'page-a' }, { id: 'page-b' }]),
      },
      userPagePermission: {
        findMany: jest.fn().mockResolvedValue([{ pageId: 'page-a' }]),
      },
      pageAccessRequest: {
        findMany: jest.fn().mockResolvedValue([{ pageId: 'page-b' }]),
        create: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    const result = await service.requestAccess('user-a', ['page-a', 'page-b']);
    expect(result.created).toHaveLength(0);
    expect(result.skipped).toEqual([
      { pageId: 'page-a', reason: 'ALREADY_APPROVED' },
      { pageId: 'page-b', reason: 'ALREADY_PENDING' },
    ]);
  });

  it('approves atomically and upserts one permission record', async () => {
    const tx = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'user-a' }, { id: 'admin-a' }]),
      },
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'request-a',
          userId: 'user-a',
          pageId: 'page-a',
          status: 'PENDING',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      userPagePermission: {
        upsert: jest.fn().mockResolvedValue({
          canView: true,
          canCreatePost: true,
          canReplyComment: false,
          canReplyMessage: false,
          canViewAnalytics: false,
        }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(
      service.approve('request-a', 'admin-a', { canCreatePost: true }),
    ).resolves.toEqual(
      expect.objectContaining({ requestId: 'request-a', status: 'APPROVED' }),
    );
    expect(tx.userPagePermission.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_pageId: { userId: 'user-a', pageId: 'page-a' } },
        update: expect.objectContaining({ canCreatePost: true, canView: true }),
      }),
    );
  });

  it('does not approve an already reviewed request', async () => {
    const tx = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'user-a' }, { id: 'admin-a' }]),
      },
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({ status: 'APPROVED' }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(
      service.approve('request-a', 'admin-a', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not allow an approved request to transition to rejected', async () => {
    const tx = {
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({ status: 'APPROVED' }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(service.reject('request-a', 'admin-a')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('propagates permission upsert failure so the database transaction rolls back', async () => {
    const tx = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'user-a' }, { id: 'admin-a' }]),
      },
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'user-a',
          pageId: 'page-a',
          status: 'PENDING',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      userPagePermission: {
        upsert: jest.fn().mockRejectedValue(new Error('database failure')),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(service.approve('request-a', 'admin-a', {})).rejects.toThrow(
      'database failure',
    );
  });
  it('creates a new request only after ownership checks', async () => {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-a' }) },
      facebookPageResource: {
        findMany: jest.fn().mockResolvedValue([{ id: 'page-a' }]),
      },
      userPagePermission: { findMany: jest.fn().mockResolvedValue([]) },
      pageAccessRequest: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({
          id: 'request-a',
          pageId: 'page-a',
          status: 'PENDING',
          requestedAt: new Date(),
        }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    const result = await service.requestAccess('user-a', ['page-a']);
    expect(result.created).toHaveLength(1);
    expect(tx.pageAccessRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { userId: 'user-a', pageId: 'page-a' } }),
    );
    expect(tx.facebookPageResource.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          connections: {
            some: {
              connection: { userId: 'user-a', status: 'ACTIVE' },
              status: { not: 'REVOKED' },
            },
          },
        }),
      }),
    );
  });

  it('reports a database uniqueness race as 409, not a duplicate pending request', async () => {
    prisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '5.22.0',
      }),
    );
    await expect(
      service.requestAccess('user-a', ['page-a']),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a pending request and records the reviewer atomically', async () => {
    const tx = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'user-a' }, { id: 'admin-a' }]),
      },
      pageAccessRequest: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ status: 'PENDING', userId: 'user-a' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(service.reject('request-a', 'admin-a')).resolves.toEqual({
      requestId: 'request-a',
      status: 'REJECTED',
    });
    expect(tx.pageAccessRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'request-a', status: 'PENDING' },
        data: expect.objectContaining({
          reviewedBy: 'admin-a',
          status: 'REJECTED',
        }),
      }),
    );
  });

  it('does not grant permission after losing an approve/reject race', async () => {
    const tx = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'user-a' }, { id: 'admin-a' }]),
      },
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({
          status: 'PENDING',
          userId: 'user-a',
          pageId: 'page-a',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      userPagePermission: { upsert: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );
    await expect(
      service.approve('request-a', 'admin-a', {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.userPagePermission.upsert).not.toHaveBeenCalled();
  });

  it('does not create an access request for a missing legacy user', async () => {
    const tx = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      facebookPageResource: { findMany: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );

    await expect(
      service.requestAccess('missing-user', ['page-a']),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.facebookPageResource.findMany).not.toHaveBeenCalled();
  });

  it('does not approve when the target user or reviewer no longer exists', async () => {
    const tx = {
      user: { findMany: jest.fn().mockResolvedValue([{ id: 'user-a' }]) },
      pageAccessRequest: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'user-a',
          pageId: 'page-a',
          status: 'PENDING',
        }),
        updateMany: jest.fn(),
      },
      userPagePermission: { upsert: jest.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    );

    await expect(
      service.approve('request-a', 'missing-admin', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.pageAccessRequest.updateMany).not.toHaveBeenCalled();
    expect(tx.userPagePermission.upsert).not.toHaveBeenCalled();
  });

  it('returns only approved own Pages with an explicit credential-free projection', async () => {
    prisma.userPagePermission.findMany.mockResolvedValueOnce([
      {
        canView: true,
        canCreatePost: false,
        canReplyComment: false,
        canReplyMessage: false,
        canViewAnalytics: false,
        page: {
          id: 'page-a',
          facebookPageId: 'remote-a',
          name: 'Page A',
          category: null,
          pictureUrl: null,
          accessTokenEncrypted: 'secret',
          appSecret: 'secret',
        },
      },
    ]);
    const pages = await service.getMyApprovedPages('user-a');
    expect(prisma.userPagePermission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-a' } }),
    );
    expect(pages[0].permissions.canView).toBe(true);
    expect(JSON.stringify(pages)).not.toMatch(
      /accessToken|pageToken|appSecret|secret/,
    );
  });

  describe('updatePermissions', () => {
    it('updates supplied permissions and preserves omitted fields', async () => {
      const existing = {
        canView: true,
        canCreatePost: false,
        canReplyComment: false,
        canReplyMessage: false,
        canViewAnalytics: false,
      };
      const tx = {
        pageAccessRequest: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'request-a',
            userId: 'user-a',
            pageId: 'page-a',
            status: 'APPROVED',
          }),
        },
        userPagePermission: {
          findUnique: jest.fn().mockResolvedValue(existing),
          update: jest.fn().mockResolvedValue({
            ...existing,
            canCreatePost: true,
          }),
        },
      };
      prisma.$transaction.mockImplementationOnce(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      );

      await expect(
        service.updatePermissions('request-a', { canCreatePost: true }),
      ).resolves.toEqual({
        requestId: 'request-a',
        status: 'APPROVED',
        permission: {
          ...existing,
          canCreatePost: true,
        },
      });
      expect(tx.userPagePermission.update).toHaveBeenCalledWith({
        where: {
          userId_pageId: {
            userId: 'user-a',
            pageId: 'page-a',
          },
        },
        data: {
          canView: true,
          canCreatePost: true,
          canReplyComment: false,
          canReplyMessage: false,
          canViewAnalytics: false,
        },
      });
    });

    it('throws when the page access request does not exist', async () => {
      const tx = {
        pageAccessRequest: {
          findUnique: jest.fn().mockResolvedValue(null),
        },
        userPagePermission: {
          findUnique: jest.fn(),
          update: jest.fn(),
        },
      };
      prisma.$transaction.mockImplementationOnce(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      );

      await expect(
        service.updatePermissions('request-a', {}),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.userPagePermission.findUnique).not.toHaveBeenCalled();
      expect(tx.userPagePermission.update).not.toHaveBeenCalled();
    });

    it.each(['PENDING', 'REJECTED'] as const)(
      'throws when the page access request status is %s',
      async (status) => {
        const tx = {
          pageAccessRequest: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'request-a',
              userId: 'user-a',
              pageId: 'page-a',
              status,
            }),
          },
          userPagePermission: {
            findUnique: jest.fn(),
            update: jest.fn(),
          },
        };
        prisma.$transaction.mockImplementationOnce(
          async (callback: (client: typeof tx) => Promise<unknown>) =>
            callback(tx),
        );

        await expect(
          service.updatePermissions('request-a', {}),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(tx.userPagePermission.findUnique).not.toHaveBeenCalled();
        expect(tx.userPagePermission.update).not.toHaveBeenCalled();
      },
    );

    it('throws when the approved request has no page permission', async () => {
      const tx = {
        pageAccessRequest: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'request-a',
            userId: 'user-a',
            pageId: 'page-a',
            status: 'APPROVED',
          }),
        },
        userPagePermission: {
          findUnique: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
        },
      };
      prisma.$transaction.mockImplementationOnce(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      );

      await expect(
        service.updatePermissions('request-a', {}),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.userPagePermission.update).not.toHaveBeenCalled();
    });
  });

  describe('setPageActive', () => {
    it('lets a system admin flip the kill switch', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ role: 'admin' });
      prisma.facebookPageResource.findUnique.mockResolvedValueOnce({
        facebookPageId: 'fb-page-a',
      });
      prisma.facebookPage.update.mockResolvedValueOnce({
        id: 'page-a',
        pageId: 'fb-page-a',
        pageName: 'Page A',
        isActive: false,
      });

      await expect(
        service.setPageActive('admin-a', 'page-a', false),
      ).resolves.toEqual(
        expect.objectContaining({ isActive: false, pageId: 'fb-page-a' }),
      );
      expect(prisma.facebookPage.update).toHaveBeenCalledWith({
        where: { pageId: 'fb-page-a' },
        data: { isActive: false },
        select: { id: true, pageId: true, pageName: true, isActive: true },
      });
      expect(crmAccess.isAdmin).not.toHaveBeenCalled();
    });

    it('lets an org admin who owns the connection flip the kill switch', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ role: 'member' });
      crmAccess.isAdmin.mockResolvedValueOnce(true);
      prisma.facebookPageAccessConnection.findFirst.mockResolvedValueOnce({
        id: 'link-a',
      });
      prisma.facebookPageResource.findUnique.mockResolvedValueOnce({
        facebookPageId: 'fb-page-a',
      });
      prisma.facebookPage.update.mockResolvedValueOnce({
        id: 'page-a',
        pageId: 'fb-page-a',
        pageName: 'Page A',
        isActive: true,
      });

      await expect(
        service.setPageActive('org-admin-a', 'page-a', true),
      ).resolves.toEqual(expect.objectContaining({ isActive: true }));
    });

    it('denies a plain member without the connection', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ role: 'member' });
      crmAccess.isAdmin.mockResolvedValueOnce(false);

      await expect(
        service.setPageActive('user-a', 'page-a', false),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.facebookPage.update).not.toHaveBeenCalled();
    });

    it('denies an org admin who does not own the connection', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ role: 'member' });
      crmAccess.isAdmin.mockResolvedValueOnce(true);
      prisma.facebookPageAccessConnection.findFirst.mockResolvedValueOnce(
        null,
      );

      await expect(
        service.setPageActive('org-admin-a', 'page-a', false),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.facebookPage.update).not.toHaveBeenCalled();
    });

    it('404s when the Page resource does not exist', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ role: 'admin' });
      prisma.facebookPageResource.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.setPageActive('admin-a', 'missing-page', false),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
