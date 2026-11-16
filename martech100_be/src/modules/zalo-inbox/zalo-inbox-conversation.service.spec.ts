import { ZaloInboxConversationService } from './zalo-inbox-conversation.service';

describe('smart inbox stored history', () => {
  let prisma: any, service: ZaloInboxConversationService;
  const row = {
    id: 'row',
    zaloMessageId: 'provider',
    messageType: 'chat.photo',
    body: null,
    attachment: {
      url: 'https://example.com/photo.jpg',
      mimeType: 'image/jpeg',
      fileSize: 123,
    },
    sentAt: new Date('2026-10-01'),
    senderId: 'sender',
    senderName: null,
    isFromSelf: false,
  };
  beforeEach(() => {
    prisma = {
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue({
          accountId: 'account',
          account: { status: 'DISCONNECTED', connectionId: null },
        }),
      },
      zaloMessage: { findMany: jest.fn().mockResolvedValue([row]) },
    };
    service = new ZaloInboxConversationService(prisma, {} as never);
  });

  it('returns real stored media offline with MIME and owner/account scope', async () => {
    const result = await service.getShared('owner', 'conversation', {
      limit: 1,
      type: 'images',
      from: '2026-09-01',
      to: '2026-10-09',
    });
    expect(result.sourceAccountId).toBe('account');
    expect(result.images[0]).toMatchObject({
      messageId: 'row',
      mimeType: 'image/jpeg',
      filesize: 123,
    });
    expect(prisma.zaloConversation.findFirst.mock.calls[0][0].where).toEqual({
      id: 'conversation',
      account: { userId: 'owner' },
    });
    expect(prisma.zaloMessage.findMany.mock.calls[0][0].where.sentAt).toEqual({
      gte: new Date('2026-09-01'),
      lte: new Date('2026-10-09'),
    });
  });

  it('advances source cursor even when a filtered page has no matching media', async () => {
    prisma.zaloMessage.findMany.mockResolvedValue([
      row,
      { ...row, id: 'older' },
    ]);
    const page = await service.getShared('owner', 'conversation', {
      limit: 1,
      type: 'videos',
    });
    expect(page.images).toEqual([]);
    expect(page.videos).toEqual([]);
    expect(page.pagination.hasMore).toBe(true);
    await service.getShared('owner', 'conversation', {
      limit: 1,
      type: 'videos',
      cursor: page.pagination.nextCursor!,
    });
    expect(
      prisma.zaloMessage.findMany.mock.calls[1][0].where.AND[0].OR[1].id.lt,
    ).toBe('row');
  });

  it('searches cached content with sender/date filters and location', async () => {
    const result = await service.searchMessages('owner', 'conversation', {
      q: ' hello ',
      senderId: 'sender',
      limit: 10,
    });
    expect(prisma.zaloMessage.findMany.mock.calls[0][0].where).toMatchObject({
      conversationId: 'conversation',
      body: { contains: 'hello' },
      senderId: 'sender',
      undoneAt: null,
    });
    expect(result.messages[0].location).toMatchObject({
      conversationId: 'conversation',
      messageId: 'row',
    });
    expect(result.source).toBe('DATABASE');
  });

  it('rejects unavailable ownership, malformed cursor/date range and blank search', async () => {
    await expect(
      service.getShared('owner', 'conversation', { limit: 10, cursor: 'bad' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.getShared('owner', 'conversation', {
        limit: 10,
        from: '2026-10-09',
        to: '2026-10-01',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.searchMessages('owner', 'conversation', { q: ' ', limit: 10 }),
    ).rejects.toMatchObject({ status: 400 });
    prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      service.getShared('other', 'conversation', { limit: 10 }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
