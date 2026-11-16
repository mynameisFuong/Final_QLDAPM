import { Reactions } from 'zca-js';
import {
  storedQuote,
  ZaloInboxActionsService,
} from './zalo-inbox-actions.service';

describe('smart inbox actions', () => {
  const quote = {
    content: 'original',
    msgType: 'webchat',
    propertyExt: { color: 0, size: 0, type: 0, subType: 0, ext: '' },
    uidFrom: 'sender',
    msgId: 'provider',
    cliMsgId: 'client',
    ts: '1700000000000',
    ttl: 0,
  };
  const target = {
    id: 'message',
    conversationId: 'conversation',
    quoteData: quote,
    undoneAt: null,
    zaloMessageId: 'provider',
    clientMessageId: 'client',
    senderId: 'sender',
    body: 'original',
    attachment: null,
    messageType: 'webchat',
    isFromSelf: true,
    hiddenForSelfAt: null,
    conversation: {
      accountId: 'account',
      threadId: 'group',
      threadType: 'GROUP',
      account: {
        status: 'CONNECTED',
        connectionId: 'connection',
        externalUserId: 'self',
      },
    },
  };
  let prisma: any, sync: any, connector: any, service: ZaloInboxActionsService;
  beforeEach(() => {
    prisma = {
      zaloMessage: { findFirst: jest.fn().mockResolvedValue(target) },
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'destination',
          accountId: 'account',
          threadId: 'group-2',
          threadType: 'GROUP',
          account: { status: 'CONNECTED', connectionId: 'connection' },
        }),
      },
      zaloInboxAction: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    sync = {
      sendMessage: jest.fn().mockResolvedValue({ messageId: 'confirmed' }),
      reactToMessage: jest.fn().mockResolvedValue({ reacted: true }),
      undoMessage: jest
        .fn()
        .mockResolvedValue({ undoneAt: '2026-10-09T00:00:00.000Z' }),
      deleteMessageForMe: jest
        .fn()
        .mockResolvedValue({ hiddenForSelfAt: '2026-10-09T00:00:00.000Z' }),
    };
    connector = {
      forwardText: jest.fn().mockResolvedValue({ messageId: 'forwarded' }),
    };
    service = new ZaloInboxActionsService(prisma, sync, connector);
  });

  it.each(['USER', 'GROUP'])(
    'passes exact stored quote and source account for %s',
    async (threadType) => {
      prisma.zaloMessage.findFirst.mockResolvedValue({
        ...target,
        conversation: { ...target.conversation, threadType },
      });
      const response = await service.reply(
        'owner',
        'message',
        'request',
        ' reply ',
      );
      expect(response.sent).toBe(true);
      expect(sync.sendMessage).toHaveBeenCalledWith(
        'owner',
        'account',
        'group',
        'reply',
        undefined,
        quote,
      );
      expect(
        prisma.zaloMessage.findFirst.mock.calls[0][0].where.conversation.account
          .userId,
      ).toBe('owner');
      expect(prisma.zaloInboxAction.update.mock.calls[0][0].data.status).toBe(
        'SUCCESS',
      );
    },
  );

  it('rejects unavailable, mismatched, withdrawn quote metadata', () => {
    for (const row of [
      { ...target, quoteData: null },
      { ...target, senderId: 'other' },
      { ...target, undoneAt: new Date() },
      { ...target, quoteData: { ...quote, ttl: null } },
      { ...target, quoteData: { ...quote, propertyExt: {} } },
    ])
      expect(() => storedQuote(row as never)).toThrow();
  });

  it('rejects other owners and offline before sending or reserving', async () => {
    prisma.zaloMessage.findFirst.mockResolvedValue(null);
    await expect(
      service.reply('other', 'message', 'request', 'reply'),
    ).rejects.toMatchObject({ status: 404 });
    prisma.zaloMessage.findFirst.mockResolvedValue({
      ...target,
      conversation: {
        ...target.conversation,
        account: { status: 'DISCONNECTED' },
      },
    });
    await expect(
      service.reply('owner', 'message', 'request', 'reply'),
    ).rejects.toMatchObject({ status: 503 });
    expect(sync.sendMessage).not.toHaveBeenCalled();
    expect(prisma.zaloInboxAction.create).not.toHaveBeenCalled();
  });

  it('replays persisted success after restart and rejects a different payload', async () => {
    await service.reply('owner', 'message', 'request', 'reply');
    const reservation = prisma.zaloInboxAction.create.mock.calls[0][0].data;
    prisma.zaloInboxAction.findUnique.mockResolvedValue({
      ...reservation,
      status: 'SUCCESS',
      response: { sent: true, messageId: 'confirmed' },
    });
    prisma.zaloMessage.findFirst.mockResolvedValue({
      ...target,
      conversation: {
        ...target.conversation,
        account: { status: 'DISCONNECTED', connectionId: null },
      },
    });
    const restarted = new ZaloInboxActionsService(prisma, sync);
    await expect(
      restarted.reply('owner', 'message', 'request', 'reply'),
    ).resolves.toMatchObject({ messageId: 'confirmed' });
    await expect(
      restarted.reply('owner', 'message', 'request', 'different'),
    ).rejects.toMatchObject({ status: 409 });
    expect(sync.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('does not send when a concurrent reservation wins', async () => {
    prisma.zaloInboxAction.create.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.reply('owner', 'message', 'request', 'reply'),
    ).rejects.toMatchObject({ status: 409 });
    expect(sync.sendMessage).not.toHaveBeenCalled();
  });

  it('does not claim success or auto retry rejected reactions', async () => {
    sync.reactToMessage.mockRejectedValue(
      new Error('private provider details'),
    );
    await expect(
      service.react('owner', 'message', 'request', Reactions.HEART),
    ).rejects.toMatchObject({ status: 503 });
    expect(prisma.zaloInboxAction.update.mock.calls[0][0].data.status).toBe(
      'UNCERTAIN',
    );
    const reservation = prisma.zaloInboxAction.create.mock.calls[0][0].data;
    prisma.zaloInboxAction.findUnique.mockResolvedValue({
      ...reservation,
      status: 'UNCERTAIN',
    });
    await expect(
      service.react('owner', 'message', 'request', Reactions.HEART),
    ).rejects.toMatchObject({ status: 409 });
    expect(sync.reactToMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects a reaction without provider cliMsgId before reserving an action', async () => {
    prisma.zaloMessage.findFirst.mockResolvedValue({
      ...target,
      clientMessageId: null,
    });
    await expect(
      service.react('owner', 'message', 'request', Reactions.HEART),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.zaloInboxAction.create).not.toHaveBeenCalled();
    expect(sync.reactToMessage).not.toHaveBeenCalled();
  });

  it('requires a confirmed provider id', async () => {
    sync.sendMessage.mockResolvedValue({ messageId: null });
    await expect(
      service.reply('owner', 'message', 'request', 'reply'),
    ).rejects.toMatchObject({ status: 503 });
    expect(prisma.zaloInboxAction.update.mock.calls[0][0].data.status).toBe(
      'UNCERTAIN',
    );
  });

  it('reports a pending or uncertain action only within the owner scope', async () => {
    prisma.zaloInboxAction.findUnique.mockResolvedValue({
      status: 'UNCERTAIN',
      response: null,
      updatedAt: new Date('2026-10-09T00:00:00.000Z'),
    });
    await expect(service.status('owner', 'request')).resolves.toMatchObject({
      status: 'UNCERTAIN',
      result: null,
    });
    expect(prisma.zaloInboxAction.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ownerId_requestId: { ownerId: 'owner', requestId: 'request' },
        },
      }),
    );
    prisma.zaloInboxAction.findUnique.mockResolvedValue(null);
    await expect(service.status('other', 'request')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('distinguishes recall for everyone from delete only for this account', async () => {
    await expect(
      service.recall('owner', 'message', 'recall-id', 'EVERYONE'),
    ).resolves.toMatchObject({ mode: 'EVERYONE', scope: 'ZALO' });
    expect(sync.undoMessage).toHaveBeenCalledWith('owner', 'message');
    expect(sync.deleteMessageForMe).not.toHaveBeenCalled();
    prisma.zaloMessage.findFirst.mockResolvedValue({
      ...target,
      isFromSelf: false,
    });
    await expect(
      service.recall('owner', 'message', 'other-id', 'EVERYONE'),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.zaloInboxAction.create).toHaveBeenCalledTimes(1);
    await expect(
      service.recall('owner', 'message', 'own-only-id', 'ONLY_ME'),
    ).resolves.toMatchObject({ mode: 'ONLY_ME', scope: 'ZALO_ONLY_ME' });
    expect(sync.deleteMessageForMe).toHaveBeenCalledWith('owner', 'message');
  });

  it('forwards text only to a conversation owned by the same source account', async () => {
    const response = await service.forward(
      'owner',
      'message',
      'destination',
      'forward-id',
    );
    expect(response).toMatchObject({
      forwarded: true,
      messageId: 'forwarded',
      syncStatus: 'LISTENER_PENDING',
    });
    expect(
      prisma.zaloConversation.findFirst.mock.calls[0][0].where,
    ).toMatchObject({
      id: 'destination',
      accountId: 'account',
      account: { userId: 'owner' },
    });
    expect(connector.forwardText).toHaveBeenCalledWith({
      connectionId: 'connection',
      threadId: 'group-2',
      threadType: 'GROUP',
      text: 'original',
    });
    prisma.zaloMessage.findFirst.mockResolvedValue({
      ...target,
      attachment: { fileUrl: 'https://example.com/file' },
    });
    await expect(
      service.forward('owner', 'message', 'destination', 'media-id'),
    ).rejects.toMatchObject({ status: 422 });
    prisma.zaloMessage.findFirst.mockResolvedValue(target);
    prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      service.forward('owner', 'message', 'other-account', 'bad-id'),
    ).rejects.toMatchObject({ status: 404 });
    expect(connector.forwardText).toHaveBeenCalledTimes(1);
  });

  it('does not claim forwarded success when Zalo rejects it', async () => {
    connector.forwardText.mockRejectedValue(new Error('provider failure'));
    await expect(
      service.forward('owner', 'message', 'destination', 'forward-id'),
    ).rejects.toMatchObject({ status: 503 });
    expect(
      prisma.zaloInboxAction.update.mock.calls.at(-1)?.[0].data.status,
    ).toBe('UNCERTAIN');
  });

  it('sends validated files sequentially and records per-file confirmation', async () => {
    const files = [
      {
        originalname: 'a.txt',
        mimetype: 'text/plain',
        buffer: Buffer.from('hello'),
      },
      {
        originalname: 'b.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7 test'),
      },
    ];
    sync.sendMessage
      .mockResolvedValueOnce({ messageId: 'first' })
      .mockResolvedValueOnce({ messageId: 'second' });
    const response = await service.sendFiles(
      'owner',
      'destination',
      'upload-id',
      files,
    );
    expect(response.files.map((file) => file.status)).toEqual([
      'SUCCESS',
      'SUCCESS',
    ]);
    expect(response.files.map((file) => file.messageId)).toEqual([
      'first',
      'second',
    ]);
    expect(
      sync.sendMessage.mock.calls.map(
        (call: unknown[]) => (call[4] as { filename: string }).filename,
      ),
    ).toEqual(['a.txt', 'b.pdf']);
    expect(
      sync.sendMessage.mock.calls.every((call: unknown[]) => call[3] === ''),
    ).toBe(true);
    expect(
      prisma.zaloInboxAction.update.mock.calls.at(-1)?.[0].data.status,
    ).toBe('SUCCESS');
  });

  it('stops a batch after a rejected file, preserving confirmed and pending statuses', async () => {
    const files = [1, 2, 3].map((n) => ({
      originalname: `${n}.txt`,
      mimetype: 'text/plain',
      buffer: Buffer.from('hello'),
    }));
    sync.sendMessage
      .mockResolvedValueOnce({ messageId: 'first' })
      .mockRejectedValueOnce(
        Object.assign(new Error('rejected'), { code: 123 }),
      );
    await expect(
      service.sendFiles('owner', 'destination', 'upload-id', files),
    ).rejects.toMatchObject({ status: 503 });
    expect(sync.sendMessage).toHaveBeenCalledTimes(2);
    const progress =
      prisma.zaloInboxAction.update.mock.calls.at(-2)?.[0].data.response;
    expect(
      progress.files.map((file: { status: string }) => file.status),
    ).toEqual(['SUCCESS', 'FAILED', 'PENDING']);
    expect(
      prisma.zaloInboxAction.update.mock.calls.at(-1)?.[0].data.status,
    ).toBe('UNCERTAIN');
  });

  it('rejects invalid MIME/content and paths before reserving or sending', async () => {
    await expect(
      service.sendFiles('owner', 'destination', 'upload-id', [
        {
          originalname: '../bad.pdf',
          mimetype: 'application/pdf',
          buffer: Buffer.from('not pdf'),
        },
      ]),
    ).rejects.toMatchObject({ status: 400 });
    expect(sync.sendMessage).not.toHaveBeenCalled();
    expect(prisma.zaloInboxAction.create).not.toHaveBeenCalled();
  });

  it('bounds timeout without a second send', async () => {
    jest.useFakeTimers();
    sync.sendMessage.mockImplementation(() => new Promise(() => undefined));
    const promise = service.reply('owner', 'message', 'request', 'reply');
    const assertion = expect(promise).rejects.toMatchObject({ status: 503 });
    await jest.advanceTimersByTimeAsync(15001);
    await assertion;
    expect(sync.sendMessage).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
