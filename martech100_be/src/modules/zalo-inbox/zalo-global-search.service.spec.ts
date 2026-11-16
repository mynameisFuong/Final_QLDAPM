import { NotFoundException } from '@nestjs/common';
import { ZaloGlobalSearchService } from './zalo-global-search.service';

const account = (id: string) => ({
  id,
  displayName: `Nick ${id}`,
  lastSyncedAt: new Date('2026-10-09T10:00:00.000Z'),
  timelineExhaustedUser: false,
  timelineExhaustedGroup: true,
});

const conversation = {
  id: 'conversation-1',
  accountId: 'account-1',
  threadId: 'group-zalo-id',
  threadType: 'GROUP' as const,
  displayName: 'Nhóm Nguyễn Gia',
  avatarUrl: 'https://img.example/group.jpg',
  account: { displayName: 'Nick account-1' },
};

const message = (
  id: string,
  sentAt: string,
  attachment: object | null = null,
) => ({
  id,
  zaloMessageId: `zalo-${id}`,
  body: attachment ? 'Báo cáo quý' : 'Xin chào Nguyễn',
  messageType: attachment ? 'chat.file' : 'chat.text',
  attachment,
  sentAt: new Date(sentAt),
  senderId: 'sender-1',
  senderName: 'Nguyễn An',
  isFromSelf: false,
  conversation,
});

function build() {
  const prisma = {
    zaloPersonalConnection: {
      findMany: jest
        .fn()
        .mockResolvedValue([account('account-1'), account('account-2')]),
    },
    zaloFriend: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'friend-1',
          accountId: 'account-1',
          zaloUserId: 'zalo-user-1',
          name: 'Nguyễn An',
          avatar: 'https://img.example/an.jpg',
          updatedAt: new Date('2026-10-09T09:00:00.000Z'),
        },
      ]),
    },
    zaloConversation: {
      findFirst: jest.fn().mockResolvedValue({ id: 'conversation-1' }),
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { threadType?: string } }) =>
          where.threadType === 'USER'
            ? Promise.resolve([
                {
                  id: 'private-1',
                  accountId: 'account-1',
                  threadId: 'zalo-user-1',
                },
              ])
            : Promise.resolve([
                {
                  ...conversation,
                  groupMemberCount: 12,
                  updatedAt: new Date('2026-10-09T08:00:00.000Z'),
                },
              ]),
        ),
    },
    zaloMessage: {
      count: jest.fn().mockResolvedValue(2),
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { attachment?: unknown } }) =>
          where.attachment
            ? Promise.resolve([
                message('file-1', '2026-10-09T06:00:00.000Z', {
                  href: 'https://cdn.example/report.pdf',
                  title: 'Báo cáo Nguyễn.pdf',
                  contentType: 'application/pdf',
                  size: 123,
                }),
              ])
            : Promise.resolve([
                message('message-1', '2026-10-09T07:00:00.000Z'),
              ]),
        ),
    },
  };
  return { prisma, service: new ZaloGlobalSearchService(prisma as never) };
}

describe('ZaloGlobalSearchService', () => {
  it('returns Vietnamese friend, group, message and file results across accounts', async () => {
    const { prisma, service } = build();
    const result = await service.search('owner', { q: 'Nguyễn', limit: 20 });

    expect(result.items.map((item) => item.resultType)).toEqual([
      'FRIEND',
      'GROUP',
      'MESSAGE',
      'FILE',
    ]);
    expect(result.items[0]).toMatchObject({
      title: 'Nguyễn An',
      sourceAccountId: 'account-1',
      conversationId: 'private-1',
    });
    expect(result.items[2].location).toEqual({
      conversationId: 'conversation-1',
      messageId: 'message-1',
    });
    expect(result.items[3].media).toMatchObject({
      filename: 'Báo cáo Nguyễn.pdf',
      mimeType: 'application/pdf',
    });
    expect(result.coverage).toMatchObject({
      scope: 'SYNCED_LOCAL_DATA_ONLY',
      completeZaloHistory: false,
    });
    expect(prisma.zaloFriend.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          account: { userId: 'owner' },
          accountId: { in: ['account-1', 'account-2'] },
          OR: expect.arrayContaining([
            { name: { contains: 'Nguyễn' } },
            { zaloUserId: { contains: 'Nguyễn' } },
          ]),
        }),
      }),
    );
  });

  it('filters one account and selected result types without querying other domains', async () => {
    const { prisma, service } = build();
    prisma.zaloPersonalConnection.findMany.mockResolvedValue([
      account('account-2'),
    ]);
    prisma.zaloMessage.findMany.mockResolvedValue([]);
    const result = await service.search('owner', {
      q: 'không có',
      accountId: 'account-2',
      types: 'MESSAGE',
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
      limit: 10,
    });
    expect(result.items).toEqual([]);
    expect(prisma.zaloFriend.findMany).not.toHaveBeenCalled();
    expect(prisma.zaloConversation.findMany).not.toHaveBeenCalled();
    expect(prisma.zaloMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversation: {
            accountId: { in: ['account-2'] },
            account: { userId: 'owner' },
          },
        }),
      }),
    );
  });

  it('scopes messages and media to one sender and one owned conversation', async () => {
    const { prisma, service } = build();
    prisma.zaloMessage.findMany.mockResolvedValue([]);
    const result = await service.search('owner', {
      q: 'báo cáo',
      conversationId: 'conversation-1',
      senderId: 'sender-1',
      limit: 10,
    });
    expect(result.filters).toMatchObject({
      conversationId: 'conversation-1',
      senderId: 'sender-1',
      types: ['MESSAGE', 'IMAGE', 'VIDEO', 'FILE'],
    });
    expect(prisma.zaloConversation.findFirst.mock.calls[0][0].where).toEqual({
      id: 'conversation-1',
      accountId: { in: ['account-1', 'account-2'] },
      account: { userId: 'owner' },
    });
    expect(prisma.zaloFriend.findMany).not.toHaveBeenCalled();
    expect(prisma.zaloMessage.findMany).toHaveBeenCalledTimes(2);
    for (const [args] of prisma.zaloMessage.findMany.mock.calls)
      expect(args.where).toMatchObject({
        conversationId: 'conversation-1',
        senderId: 'sender-1',
      });
    expect(prisma.zaloMessage.count.mock.calls[0][0].where).toMatchObject({
      conversationId: 'conversation-1',
      senderId: 'sender-1',
    });
  });

  it('rejects sender filters on friend/group results and foreign conversations', async () => {
    const { prisma, service } = build();
    await expect(
      service.search('owner', {
        q: 'nguyễn',
        senderId: 'sender-1',
        types: 'FRIEND,MESSAGE',
        limit: 10,
      }),
    ).rejects.toMatchObject({ status: 400 });
    prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      service.search('owner', {
        q: 'nguyễn',
        conversationId: 'someone-elses',
        limit: 10,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.zaloMessage.findMany).not.toHaveBeenCalled();
  });

  it('binds the cursor to the sender filter', async () => {
    const { prisma, service } = build();
    prisma.zaloMessage.findMany.mockResolvedValue([
      message('message-3', '2026-10-09T09:00:00.000Z'),
      message('message-2', '2026-10-09T08:00:00.000Z'),
      message('message-1', '2026-10-09T07:00:00.000Z'),
    ]);
    const first = await service.search('owner', {
      q: 'Nguyễn',
      types: 'MESSAGE',
      senderId: 'sender-1',
      limit: 2,
    });
    await expect(
      service.search('owner', {
        q: 'Nguyễn',
        types: 'MESSAGE',
        senderId: 'sender-2',
        limit: 2,
        cursor: first.pagination.nextCursor!,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('uses a filter-bound cursor and returns the next page', async () => {
    const { prisma, service } = build();
    prisma.zaloFriend.findMany.mockResolvedValue([]);
    prisma.zaloConversation.findMany.mockResolvedValue([]);
    prisma.zaloMessage.findMany.mockResolvedValue([
      message('message-3', '2026-10-09T09:00:00.000Z'),
      message('message-2', '2026-10-09T08:00:00.000Z'),
      message('message-1', '2026-10-09T07:00:00.000Z'),
    ]);
    const first = await service.search('owner', {
      q: 'Nguyễn',
      types: 'MESSAGE',
      limit: 2,
    });
    expect(first.pagination.hasMore).toBe(true);
    expect(first.pagination.nextCursor).toEqual(expect.any(String));
    const second = await service.search('owner', {
      q: 'Nguyễn',
      types: 'MESSAGE',
      limit: 2,
      cursor: first.pagination.nextCursor!,
    });
    expect(second.items.map((item) => item.messageId)).toEqual(['message-1']);
    await expect(
      service.search('owner', {
        q: 'khác',
        types: 'MESSAGE',
        limit: 2,
        cursor: first.pagination.nextCursor!,
      }),
    ).rejects.toThrow('Cursor');
  });

  it('does not reveal whether an account belongs to another owner', async () => {
    const { prisma, service } = build();
    prisma.zaloPersonalConnection.findMany.mockResolvedValue([]);
    await expect(
      service.search('owner', {
        q: 'Nguyễn',
        accountId: '00000000-0000-4000-8000-000000000001',
        limit: 20,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.zaloFriend.findMany).not.toHaveBeenCalled();
    expect(prisma.zaloMessage.findMany).not.toHaveBeenCalled();
  });
});
