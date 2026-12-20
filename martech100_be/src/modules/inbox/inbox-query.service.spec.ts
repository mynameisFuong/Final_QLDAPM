import { NotFoundException } from '@nestjs/common';
import { InboxQueryService } from './inbox-query.service';
import { InboxController } from './inbox.controller';

describe('Facebook Inbox markRead after merge', () => {
  function harness(allowed: boolean) {
    const prisma = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      conversation: {
        findFirst: jest
          .fn()
          .mockResolvedValue(allowed ? { id: 'thread' } : null),
        update: jest.fn().mockResolvedValue({}),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({
            unreadCount: 0,
            markedUnreadAt: new Date('2026-11-16T02:00:00Z'),
          }),
      },
    };
    const access = {
      scope: jest.fn().mockResolvedValue({ pageIds: ['page'] }),
    };
    const notifications = {
      markReadByDedupeKey: jest.fn().mockResolvedValue(undefined),
    };
    const events = { emitConversationChanged: jest.fn() };
    const query = new InboxQueryService(
      prisma as never,
      notifications as never,
      access as never,
      events as never,
    );
    const controller = new InboxController(
      query,
      {} as never,
      {} as never,
      access as never,
      {} as never,
    );
    return { prisma, access, notifications, controller, events };
  }
  it('passes actor/thread in the correct order and clears only that actor notification after authorization', async () => {
    const h = harness(true);
    expect(
      await h.controller.markRead({ id: 'actor' } as never, 'thread'),
    ).toEqual({ threadId: 'thread', unreadCount: 0, markedUnreadAt: null });
    expect(h.access.scope).toHaveBeenCalledWith('actor');
    expect(h.prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: { id: 'thread', pageId: { in: ['page'] } },
      select: { id: true },
    });
    expect(h.prisma.$executeRaw).toHaveBeenCalledWith(
      expect.objectContaining({
        values: ['thread'],
      }),
    );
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
    expect(h.prisma.$executeRaw).not.toHaveBeenCalled();
    expect(h.notifications.markReadByDedupeKey).not.toHaveBeenCalled();
  });
  it('stores a manual unread mark without fabricating messages or changing message recency', async () => {
    const h = harness(true);
    expect(
      await h.controller.markUnread({ id: 'actor' } as never, 'thread'),
    ).toEqual({
      threadId: 'thread',
      unreadCount: 1,
      markedUnreadAt: '2026-11-16T02:00:00.000Z',
    });
    const statement = h.prisma.$executeRaw.mock.calls[0][0];
    expect(statement.sql).toContain('SET marked_unread_at =');
    expect(statement.sql).not.toMatch(/updated_at|unread_count/);
    expect(statement.values).toEqual([expect.any(Date), 'thread']);
    expect(h.events.emitConversationChanged).toHaveBeenCalledWith('thread');
    expect(h.notifications.markReadByDedupeKey).not.toHaveBeenCalled();
  });
  it('rejects unread marks outside the actor page scope before any write or broadcast', async () => {
    const h = harness(false);
    await expect(
      h.controller.markUnread({ id: 'actor' } as never, 'thread'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.prisma.$executeRaw).not.toHaveBeenCalled();
    expect(h.events.emitConversationChanged).not.toHaveBeenCalled();
  });
  it('loads the linked thread through the authenticated actor', async () => {
    const h = harness(true);
    const row = { threadId: 'thread', messages: [] };
    const read = jest
      .spyOn(InboxQueryService.prototype, 'getConversation')
      .mockResolvedValueOnce(row as never);
    try {
      expect(
        await h.controller.getConversation({ id: 'actor' } as never, 'thread'),
      ).toEqual(row);
      expect(read).toHaveBeenCalledWith('actor', 'thread');
      expect(h.prisma.$executeRaw).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it('rejects a linked thread outside the actor page scope', async () => {
    const h = harness(false);
    await expect(
      h.controller.getConversation({ id: 'actor' } as never, 'thread'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.access.scope).toHaveBeenCalledWith('actor');
    expect(h.prisma.conversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'thread', pageId: { in: ['page'] } },
      }),
    );
  });
});
