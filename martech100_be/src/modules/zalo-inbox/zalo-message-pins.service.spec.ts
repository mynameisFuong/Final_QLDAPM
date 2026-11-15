import { ZaloMessagePinsService } from './zalo-message-pins.service';

describe('local Zalo message pins', () => {
  let prisma: any, service: ZaloMessagePinsService;
  beforeEach(() => {
    prisma = {
      zaloMessage: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'message', conversationId: 'conversation' }),
      },
      zaloConversation: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'conversation', accountId: 'account' }),
      },
      zaloMessagePin: {
        upsert: jest
          .fn()
          .mockResolvedValue({ pinnedAt: new Date('2026-10-09') }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest.fn().mockResolvedValue({ id: 'cursor' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    service = new ZaloMessagePinsService(prisma);
  });
  it('upserts and removes a local pin only on an owned visible message', async () => {
    await expect(service.pin('owner', 'message')).resolves.toMatchObject({
      mode: 'LOCAL',
      conversationId: 'conversation',
    });
    expect(prisma.zaloMessage.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'message',
      hiddenForSelfAt: null,
      conversation: { account: { userId: 'owner' } },
    });
    expect(prisma.zaloMessagePin.upsert.mock.calls[0][0].where).toEqual({
      ownerId_messageId: { ownerId: 'owner', messageId: 'message' },
    });
    await service.unpin('owner', 'message');
    expect(prisma.zaloMessagePin.deleteMany).toHaveBeenCalledWith({
      where: { ownerId: 'owner', messageId: 'message' },
    });
  });
  it('lists message locations with owner/account scope and validates cursor ownership', async () => {
    prisma.zaloMessagePin.findMany.mockResolvedValue([
      {
        id: 'pin',
        pinnedAt: new Date('2026-10-09'),
        message: {
          id: 'message',
          body: 'hello',
          sentAt: new Date('2026-10-08'),
          undoneAt: null,
        },
      },
    ]);
    const result = await service.list('owner', 'conversation', 20, 'cursor');
    expect(result.items[0].location).toEqual({
      conversationId: 'conversation',
      messageId: 'message',
    });
    expect(prisma.zaloConversation.findFirst.mock.calls[0][0].where).toEqual({
      id: 'conversation',
      account: { userId: 'owner' },
    });
    expect(prisma.zaloMessagePin.findMany.mock.calls[0][0].where).toEqual({
      ownerId: 'owner',
      message: { conversationId: 'conversation', hiddenForSelfAt: null },
    });
    prisma.zaloMessagePin.findFirst.mockResolvedValue(null);
    await expect(
      service.list('owner', 'conversation', 20, 'other'),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('does not expose another owner’s message or conversation', async () => {
    prisma.zaloMessage.findFirst.mockResolvedValue(null);
    await expect(service.pin('other', 'message')).rejects.toMatchObject({
      status: 404,
    });
    prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      service.list('other', 'conversation', 20),
    ).rejects.toMatchObject({ status: 404 });
  });
});
