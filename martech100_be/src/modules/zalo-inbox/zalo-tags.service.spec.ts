import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloTagsService } from './zalo-tags.service';

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

describe('ZaloTagsService', () => {
  const prisma = {
    zaloPersonalConnection: { findFirst: jest.fn() },
    zaloTag: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    zaloConversation: { findFirst: jest.fn(), findUnique: jest.fn() },
    zaloConversationTag: { deleteMany: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const identities = { replaceTags: jest.fn().mockResolvedValue(undefined) };
  const service = new ZaloTagsService(
    prisma as unknown as PrismaService,
    identities as never,
  );

  beforeEach(() => jest.clearAllMocks());

  describe('findAll', () => {
    it('refuses to list tags for an account the caller does not own', async () => {
      prisma.zaloPersonalConnection.findFirst.mockResolvedValue(null);

      await expect(
        service.findAll('user-a', { accountId: 'account-1' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.zaloTag.findMany).not.toHaveBeenCalled();
    });

    it('scopes the list to the caller even with no accountId filter', async () => {
      prisma.zaloTag.findMany.mockResolvedValue([]);

      await service.findAll('user-a', {});

      expect(prisma.zaloTag.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-a' } }),
      );
    });

    it('returns the same catalogue regardless of which owned nick is passed', async () => {
      prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
        id: 'account-1',
      });
      prisma.zaloTag.findMany.mockResolvedValue([]);

      await service.findAll('user-a', { accountId: 'account-1' });

      expect(prisma.zaloTag.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-a' } }),
      );
    });
  });

  describe('create', () => {
    it('refuses to create a tag on an account the caller does not own', async () => {
      prisma.zaloPersonalConnection.findFirst.mockResolvedValue(null);

      await expect(
        service.create('user-a', { accountId: 'account-1', name: 'VIP' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('turns a duplicate name into a clear Vietnamese error', async () => {
      prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
        id: 'account-1',
      });
      prisma.zaloTag.create.mockRejectedValue(uniqueViolation());

      await expect(
        service.create('user-a', { accountId: 'account-1', name: 'VIP' }),
      ).rejects.toThrow(ConflictException);
    });

    it('trims the name before saving', async () => {
      prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
        id: 'account-1',
      });
      prisma.zaloTag.create.mockResolvedValue({ id: 'tag-1' });

      await service.create('user-a', {
        accountId: 'account-1',
        name: '  VIP  ',
      });

      expect(prisma.zaloTag.create).toHaveBeenCalledWith({
        data: { userId: 'user-a', name: 'VIP' },
      });
    });
  });

  describe('update / remove', () => {
    it('refuses to update a tag the caller does not own', async () => {
      prisma.zaloTag.findFirst.mockResolvedValue(null);

      await expect(
        service.update('user-a', 'tag-1', { name: 'New' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('refuses to delete a tag the caller does not own', async () => {
      prisma.zaloTag.findFirst.mockResolvedValue(null);

      await expect(service.remove('user-a', 'tag-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.zaloTag.delete).not.toHaveBeenCalled();
    });
  });

  describe('setConversationTags', () => {
    it("refuses when the conversation is not the caller's own", async () => {
      prisma.zaloConversation.findFirst.mockResolvedValue(null);

      await expect(
        service.setConversationTags('user-a', 'conv-1', { tags: ['tag-1'] }),
      ).rejects.toThrow(NotFoundException);
    });

    it("refuses a tag id that does not belong to the caller", async () => {
      prisma.zaloConversation.findFirst.mockResolvedValue({
        id: 'conv-1',
      });
      prisma.zaloTag.count.mockResolvedValue(1); // asked for 2, only 1 is valid

      await expect(
        service.setConversationTags('user-a', 'conv-1', {
          tags: ['tag-1', 'tag-2'],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('replaces the full tag set inside a transaction', async () => {
      prisma.zaloConversation.findFirst.mockResolvedValue({
        id: 'conv-1',
        accountId: 'account-1',
      });
      prisma.zaloTag.count.mockResolvedValue(2);
      prisma.$transaction.mockResolvedValue([{}, {}]);
      prisma.zaloConversation.findUnique.mockResolvedValue({
        id: 'conv-1',
        tags: [],
      });

      await service.setConversationTags('user-a', 'conv-1', {
        tags: ['tag-1', 'tag-2'],
      });

      expect(identities.replaceTags).toHaveBeenCalledWith(
        'user-a',
        { conversationId: 'conv-1' },
        ['tag-1', 'tag-2'],
      );
    });

    it('clears every tag when given an empty list, without re-validating tag ids', async () => {
      prisma.zaloConversation.findFirst.mockResolvedValue({
        id: 'conv-1',
        accountId: 'account-1',
      });
      prisma.$transaction.mockResolvedValue([{}]);
      prisma.zaloConversation.findUnique.mockResolvedValue({
        id: 'conv-1',
        tags: [],
      });

      await service.setConversationTags('user-a', 'conv-1', { tags: [] });

      expect(prisma.zaloTag.count).not.toHaveBeenCalled();
      expect(prisma.zaloConversationTag.createMany).not.toHaveBeenCalled();
      expect(identities.replaceTags).toHaveBeenCalledWith(
        'user-a',
        { conversationId: 'conv-1' },
        [],
      );
    });
  });
});
