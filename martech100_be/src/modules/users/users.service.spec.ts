import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const prisma = {
    organizationMember: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    user: {
      update: jest.fn(),
      findUnique: jest.fn(),
      delete: jest.fn(),
    },
    facebookToken: { findUnique: jest.fn() },
    facebookPageConnection: { findFirst: jest.fn() },
    facebookOAuthState: { findFirst: jest.fn() },
    customerNote: { findFirst: jest.fn() },
    facebookConnection: { findFirst: jest.fn() },
    pageAccessRequest: { findFirst: jest.fn() },
    userPagePermission: { findFirst: jest.fn() },
    tikTokAccount: { findFirst: jest.fn() },
  };
  let service: UsersService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-a',
      username: 'user',
      email: 'user@example.com',
      role: 'member',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.facebookToken.findUnique.mockResolvedValue(null);
    prisma.facebookPageConnection.findFirst.mockResolvedValue(null);
    prisma.facebookOAuthState.findFirst.mockResolvedValue(null);
    prisma.customerNote.findFirst.mockResolvedValue(null);
    prisma.facebookConnection.findFirst.mockResolvedValue(null);
    prisma.pageAccessRequest.findFirst.mockResolvedValue(null);
    prisma.userPagePermission.findFirst.mockResolvedValue(null);
    prisma.tikTokAccount.findFirst.mockResolvedValue(null);
    service = new UsersService(prisma as unknown as PrismaService);
  });

  it('blocks system admin self-demotion, but permits editing the profile', async () => {
    prisma.organizationMember.findFirst.mockResolvedValue({ orgId: 'org' });
    prisma.organizationMember.findUnique.mockResolvedValue({
      userId: 'user-a',
    });

    await expect(
      service.updateManagedAdmin('user-a', 'user-a', { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    await service.updateManagedAdmin('user-a', 'user-a', {
      username: 'edited',
    });
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });

  it('rejects system admin creation, promotion, removal and demotion', async () => {
    const dto = {
      username: 'test',
      email: 'user@example.com',
      password: 'testpass',
      role: 'admin' as const,
    };
    await expect(
      service.createManagedUser('user-a', dto),
    ).rejects.toBeInstanceOf(ForbiddenException);
    prisma.organizationMember.findFirst.mockResolvedValue({ orgId: 'org' });
    await expect(
      service.createManagedUsersBulk('user-a', [dto]),
    ).resolves.toMatchObject([{ status: 'error' }]);
    await expect(
      service.update('user-a', { role: 'admin' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    prisma.user.findUnique.mockResolvedValue({ role: 'admin' });
    await expect(service.remove('user-a')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.update('user-a', { role: 'member' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('blocks deletion when a new table still references the MyISAM user', async () => {
    prisma.facebookConnection.findFirst.mockResolvedValueOnce({
      id: 'connection-a',
    });

    await expect(service.remove('user-a')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('deletes a user only when no legacy or new records reference it', async () => {
    prisma.user.delete.mockResolvedValueOnce({ id: 'user-a' });

    await service.remove('user-a');

    expect(prisma.user.delete).toHaveBeenCalledWith({
      where: { id: 'user-a' },
    });
  });
});
