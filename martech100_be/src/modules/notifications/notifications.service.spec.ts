import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const prisma = {
    notification: {
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const service = new NotificationsService(prisma as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  describe('create', () => {
    it('writes a new row', async () => {
      prisma.notification.create.mockResolvedValue({});

      await service.create({
        userId: 'user-a',
        type: 'INBOX_MESSAGE',
        title: 'Khách A',
        body: 'Xin chào',
      });

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-a',
          type: 'INBOX_MESSAGE',
          title: 'Khách A',
          body: 'Xin chào',
        }),
      });
    });

    it('never throws when the write fails', async () => {
      prisma.notification.create.mockRejectedValue(new Error('db down'));

      await expect(
        service.create({ userId: 'user-a', type: 'X', title: 'T' }),
      ).resolves.toBeUndefined();
    });
  });

  describe('upsertUnread', () => {
    it('creates a new row when there is no unread notification for the same dedupe key', async () => {
      prisma.notification.findFirst.mockResolvedValue(null);
      prisma.notification.create.mockResolvedValue({});

      await service.upsertUnread({
        userId: 'user-a',
        type: 'INBOX_MESSAGE',
        dedupeKey: 'conversation-1',
        title: 'Khách A',
        body: 'Tin 1',
      });

      expect(prisma.notification.findFirst).toHaveBeenCalledWith({
        where: {
          userId: 'user-a',
          type: 'INBOX_MESSAGE',
          dedupeKey: 'conversation-1',
          readAt: null,
        },
        select: { id: true },
      });
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          dedupeKey: 'conversation-1',
          body: 'Tin 1',
        }),
      });
      expect(prisma.notification.update).not.toHaveBeenCalled();
    });

    it('updates the existing unread row instead of creating another one', async () => {
      prisma.notification.findFirst.mockResolvedValue({ id: 'notif-1' });
      prisma.notification.update.mockResolvedValue({});

      await service.upsertUnread({
        userId: 'user-a',
        type: 'INBOX_MESSAGE',
        dedupeKey: 'conversation-1',
        title: 'Khách A',
        body: 'Tin 2',
      });

      expect(prisma.notification.update).toHaveBeenCalledWith({
        where: { id: 'notif-1' },
        data: expect.objectContaining({
          body: 'Tin 2',
          createdAt: expect.any(Date),
        }),
      });
      expect(prisma.notification.create).not.toHaveBeenCalled();
    });

    it('never throws when the lookup or write fails', async () => {
      prisma.notification.findFirst.mockRejectedValue(new Error('db down'));

      await expect(
        service.upsertUnread({
          userId: 'user-a',
          type: 'X',
          dedupeKey: 'k',
          title: 'T',
        }),
      ).resolves.toBeUndefined();
    });
  });

  describe('markRead / markAllRead', () => {
    it("scopes markRead to the given user so one user cannot mark another's notification read", async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 1 });

      await service.markRead('user-a', 'notif-1');

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { id: 'notif-1', userId: 'user-a', readAt: null },
        data: { readAt: expect.any(Date) },
      });
    });

    it('marks every unread notification for the user as read', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 3 });

      await service.markAllRead('user-a');

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-a', readAt: null },
        data: { readAt: expect.any(Date) },
      });
    });
  });

  it('countUnread counts only unread notifications for the user', async () => {
    prisma.notification.count.mockResolvedValue(2);

    await expect(service.countUnread('user-a')).resolves.toBe(2);
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: { userId: 'user-a', readAt: null },
    });
  });
});
