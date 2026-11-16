import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const prisma = {
    user: {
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
      role: 'admin',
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
