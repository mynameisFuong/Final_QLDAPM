import { NotFoundException } from '@nestjs/common';
import { InboxQueryService } from './inbox-query.service';
import { InboxController } from './inbox.controller';

describe('Facebook Inbox markRead after merge', () => {
  function harness(allowed: boolean) {
    const prisma = {
      conversation: {
        findFirst: jest
          .fn()
          .mockResolvedValue(allowed ? { id: 'thread' } : null),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const access = {
      scope: jest.fn().mockResolvedValue({ pageIds: ['page'] }),
    };
    const notifications = {
      markReadByDedupeKey: jest.fn().mockResolvedValue(undefined),
    };
    const query = new InboxQueryService(
      prisma as never,
      notifications as never,
      access as never,
    );
    const controller = new InboxController(
      query,
      {} as never,
      {} as never,
      access as never,
      {} as never,
    );
    return { prisma, access, notifications, controller };
  }
  it('passes actor/thread in the correct order and clears only that actor notification after authorization', async () => {
    const h = harness(true);
    expect(
      await h.controller.markRead({ id: 'actor' } as never, 'thread'),
    ).toEqual({ threadId: 'thread', unreadCount: 0 });
    expect(h.access.scope).toHaveBeenCalledWith('actor');
    expect(h.prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: { id: 'thread', pageId: { in: ['page'] } },
      select: { id: true },
    });
    expect(h.prisma.conversation.update).toHaveBeenCalledWith({
      where: { id: 'thread' },
      data: { unreadCount: 0 },
    });
    expect(h.notifications.markReadByDedupeKey).toHaveBeenCalledWith(
      'actor',
      'INBOX_MESSAGE',
      'thread',
    );
  });
  it('does not mutate conversation or notification for unauthorized access', async () => {
    const h = harness(false);
    await expect(
      h.controller.markRead({ id: 'actor' } as never, 'thread'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.prisma.conversation.update).not.toHaveBeenCalled();
    expect(h.notifications.markReadByDedupeKey).not.toHaveBeenCalled();
  });
});
