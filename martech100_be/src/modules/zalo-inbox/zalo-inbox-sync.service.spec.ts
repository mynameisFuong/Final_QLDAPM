import { Prisma } from '@prisma/client';
import {
  ZaloPersonalConnector,
  ZaloPersonalIncomingMessage,
} from '../zalo-personal/zalo-personal.connector';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';

const CONNECTION_ID = '11111111-1111-4111-8111-111111111111';

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function incoming(
  overrides: Partial<ZaloPersonalIncomingMessage> = {},
): ZaloPersonalIncomingMessage {
  return {
    userId: 'user-a',
    connectionId: CONNECTION_ID,
    threadId: 'peer-1',
    threadType: 'USER',
    messageId: 'msg-1',
    clientMessageId: 'cli-1',
    senderId: 'peer-1',
    senderName: 'Khách A',
    isSelf: false,
    messageType: 'webchat',
    body: 'Chào shop',
    attachment: null,
    sentAt: new Date('2026-10-03T10:00:00.000Z'),
    receivedAt: new Date('2026-10-03T10:00:00.100Z'),
    ...overrides,
  };
}

describe('ZaloInboxSyncService', () => {
  const accountStore = {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  };
  const conversationStore = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    upsert: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const messageStore = {
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
    findFirst: jest.fn(),
  };
  const seenByStore = {
    upsert: jest.fn(),
  };
  const prisma = {
    zaloPersonalConnection: accountStore,
    zaloConversation: conversationStore,
    zaloMessage: messageStore,
    zaloConversationSeenBy: seenByStore,
  };
  const connector: jest.Mocked<ZaloPersonalConnector> = {
    listFriends: jest.fn(),
    startConnection: jest.fn(),
    getConnectionStatus: jest.fn(),
    disconnect: jest.fn(),
    onMessage: jest.fn(),
    onUndo: jest.fn(),
    onReaction: jest.fn(),
    onSeen: jest.fn(),
    undoMessage: jest.fn(),
    deleteMessageForMe: jest.fn(),
    forwardText: jest.fn(),
    sendVoice: jest.fn(),
    addReaction: jest.fn(),
    sendMessage: jest.fn(),
    sendSticker: jest.fn(),
    fetchThreadProfile: jest.fn(),
    fetchOwnProfile: jest.fn(),
    fetchConversationProfile: jest.fn(),
    fetchConversationSettings: jest.fn(),
    setPinnedConversation: jest.fn(),
    setMutedConversation: jest.fn(),
    setUnreadConversation: jest.fn(),
    setFriendAlias: jest.fn(),
    leaveGroup: jest.fn(),
    searchStickers: jest.fn(),
    getStickerCategory: jest.fn(),
    listGroups: jest.fn(),
    listAliases: jest.fn(),
    fetchRecentInbox: jest.fn(),
    fetchOldMessages: jest.fn(),
    fetchConversationHistory: jest.fn(),
    findContactByPhone: jest.fn(),
    sendFriendRequest: jest.fn(),
    addGroupMembers: jest.fn(),
    fetchGroupMembers: jest.fn(),
    getFriendRequestStatus: jest.fn(),
  };
  const notifications = { upsertUnread: jest.fn(), create: jest.fn() };
  const events = { emit: jest.fn() };
  const service = new ZaloInboxSyncService(
    prisma as never,
    connector,
    notifications as never,
    events as never,
  );

  it('preserves the provider id if saving its confirmed message fails', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    });
    conversationStore.findUnique.mockResolvedValue({
      id: 'conversation-1',
      threadType: 'USER',
    });
    connector.sendMessage.mockResolvedValue({ messageId: 'confirmed-id' });
    messageStore.create.mockRejectedValue(new Error('database unavailable'));
    await expect(
      service.sendMessage('user-a', 'account-1', 'peer-1', 'text'),
    ).rejects.toMatchObject({ providerMessageId: 'confirmed-id' });
    expect(connector.sendMessage).toHaveBeenCalledTimes(1);
  });

  beforeEach(() => {
    (service as any).manualSyncCooldown.clear();
    jest.clearAllMocks();
    notifications.upsertUnread.mockResolvedValue(undefined);
    accountStore.findFirst.mockResolvedValue({ id: 'account-1' });
    accountStore.update.mockResolvedValue({});
    conversationStore.findUnique.mockResolvedValue(null);
    conversationStore.findFirst.mockResolvedValue({ id: 'conversation-1' });
    conversationStore.findMany.mockResolvedValue([]);
    conversationStore.upsert.mockResolvedValue({
      id: 'conversation-1',
      historySyncedAt: null,
    });
    conversationStore.updateMany.mockResolvedValue({ count: 1 });
    conversationStore.update.mockResolvedValue({});
    messageStore.create.mockResolvedValue({});
    messageStore.updateMany.mockResolvedValue({ count: 1 });
    messageStore.update.mockResolvedValue({});
    connector.fetchThreadProfile.mockResolvedValue({
      displayName: 'Khách A',
      avatarUrl: 'https://example.com/a.jpg',
    });
    connector.fetchGroupMembers.mockResolvedValue(null);
    connector.listAliases.mockResolvedValue([]);
    connector.fetchConversationHistory.mockResolvedValue({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  it('creates the thread on first sight and stores the message', async () => {
    await service.ingest(incoming());

    expect(conversationStore.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          accountId: 'account-1',
          threadId: 'peer-1',
          threadType: 'USER',
          displayName: 'Khách A',
        }),
      }),
    );
    expect(messageStore.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: 'conversation-1',
        zaloMessageId: 'msg-1',
        body: 'Chào shop',
        isFromSelf: false,
      }),
    });
    expect(conversationStore.update).toHaveBeenCalledWith({
      where: { id: 'conversation-1' },
      data: { unreadCount: { increment: 1 } },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'user-a',
      'message:new',
      expect.objectContaining({
        conversationId: 'conversation-1',
        messageId: 'msg-1',
        transportLatencyMs: 100,
      }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      'user-a',
      'conversation:update',
      expect.objectContaining({ conversationId: 'conversation-1' }),
    );
  });

  it('notifies the nick owner when a peer message arrives', async () => {
    await service.ingest(incoming({ senderName: 'Khách A', body: 'Xin chào' }));

    expect(notifications.upsertUnread).toHaveBeenCalledWith({
      userId: 'user-a',
      type: 'INBOX_MESSAGE',
      dedupeKey: 'conversation-1',
      title: 'Khách A',
      body: 'Xin chào',
      link: '/workspace/zalo?conversation=conversation-1',
      data: { source: 'ZALO', conversationId: 'conversation-1' },
    });
  });

  it('does not notify for a message we sent ourselves', async () => {
    await service.ingest(incoming({ isSelf: true, senderId: 'zalo-123' }));

    expect(notifications.upsertUnread).not.toHaveBeenCalled();
  });

  it('suppresses Notifications for a muted conversation and for duplicate listener events', async () => {
    const state = {
      persistLiveMessage: jest.fn().mockResolvedValue({}),
      shouldNotify: jest.fn().mockResolvedValue(false),
    };
    const c1 = new ZaloInboxSyncService(
      prisma as never,
      connector,
      notifications as never,
      events as never,
      undefined,
      state as never,
    );
    await c1.ingest(incoming());
    expect(state.persistLiveMessage).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({
        conversationId: 'conversation-1',
        zaloMessageId: 'msg-1',
      }),
    );
    expect(notifications.upsertUnread).not.toHaveBeenCalled();
    state.shouldNotify.mockResolvedValue(true);
    state.persistLiveMessage.mockRejectedValue(uniqueViolation());
    await c1.ingest(incoming());
    expect(notifications.upsertUnread).not.toHaveBeenCalled();
  });

  it('falls back to a type label when a message carries no text', async () => {
    await service.ingest(
      incoming({ body: null, messageType: 'chat.photo', attachment: { a: 1 } }),
    );

    expect(conversationStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastMessage: '[Hình ảnh]' }),
      }),
    );
  });

  it('ignores a redelivered message instead of double-counting it', async () => {
    messageStore.create.mockRejectedValue(uniqueViolation());

    await service.ingest(incoming());

    expect(conversationStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { lastMessageAt: null },
            { lastMessageAt: { lt: incoming().sentAt } },
          ],
        }),
      }),
    );
    expect(conversationStore.update).not.toHaveBeenCalled();
  });

  it('ignores a message whose session no longer maps to a nick', async () => {
    accountStore.findFirst.mockResolvedValue(null);

    await service.ingest(incoming());

    expect(messageStore.create).not.toHaveBeenCalled();
  });

  it('clears the unread badge when our own nick wrote last', async () => {
    await service.ingest(incoming({ isSelf: true, senderId: 'zalo-123' }));

    expect(conversationStore.update).toHaveBeenCalledWith({
      where: { id: 'conversation-1' },
      data: { unreadCount: 0 },
    });
  });

  it('only advances the chat-list summary for a newer message', async () => {
    await service.ingest(incoming());

    expect(conversationStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { lastMessageAt: null },
            { lastMessageAt: { lte: new Date('2026-10-03T10:00:00.000Z') } },
          ],
        }),
      }),
    );
  });

  it('refuses to send from a nick that is not connected', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'ERROR',
    });

    await expect(
      service.sendMessage('user-a', 'account-1', 'peer-1', 'xin chào'),
    ).rejects.toThrow('chưa kết nối');
    expect(connector.sendMessage).not.toHaveBeenCalled();
  });

  // RECONNECTING is a relogin in flight, not a failure: the send goes
  // through and the connection manager waits the relogin out at the point a
  // live session is needed. See `zalo-connection-status.ts`.
  it('still sends from a nick that is reconnecting', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'RECONNECTING',
    });

    await expect(
      service.sendMessage('user-a', 'account-1', 'peer-1', 'xin chào'),
    ).resolves.toBeDefined();
    expect(connector.sendMessage).toHaveBeenCalled();
  });

  it('refuses to send from a nick owned by someone else', async () => {
    accountStore.findFirst.mockResolvedValue(null);

    await expect(
      service.sendMessage('user-a', 'account-1', 'peer-1', 'xin chào'),
    ).rejects.toThrow('Không tìm thấy nick Zalo.');
  });

  it('never routes a bulk personal message to a stored group conversation', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    });
    conversationStore.findUnique.mockResolvedValue({
      id: 'group',
      threadType: 'GROUP',
    });
    await expect(
      service.sendMessage(
        'user-a',
        'account-1',
        '123456789',
        'personal text',
        undefined,
        undefined,
        undefined,
        undefined,
        'USER',
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(connector.sendMessage).not.toHaveBeenCalled();
  });

  it('sends through the live session and records the reply locally', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    });
    conversationStore.findUnique.mockResolvedValue({
      id: 'conversation-1',
      threadType: 'GROUP',
    });
    connector.sendMessage.mockResolvedValue({ messageId: 'msg-9' });

    await expect(
      service.sendMessage('user-a', 'account-1', 'group-1', 'xin chào'),
    ).resolves.toEqual({ messageId: 'msg-9' });

    expect(connector.sendMessage).toHaveBeenCalledWith({
      connectionId: CONNECTION_ID,
      threadId: 'group-1',
      threadType: 'GROUP',
      text: 'xin chào',
    });
    expect(messageStore.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversationId: 'conversation-1',
        zaloMessageId: 'msg-9',
        isFromSelf: true,
        body: 'xin chào',
      }),
    });
  });

  it('forwards exact quote metadata and stores a reply only after provider confirmation', async () => {
    const quote = {
      content: 'original',
      msgType: 'webchat',
      propertyExt: { color: 0, size: 0, type: 0, subType: 0, ext: '' },
      uidFrom: 'peer',
      msgId: 'prior',
      cliMsgId: 'client',
      ts: '1700000000000',
      ttl: 0,
    };
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    });
    conversationStore.findUnique.mockResolvedValue({
      id: 'conversation-1',
      threadType: 'GROUP',
    });
    connector.sendMessage
      .mockResolvedValueOnce({ messageId: null })
      .mockResolvedValueOnce({ messageId: 'confirmed' });
    await expect(
      service.sendMessage(
        'user-a',
        'account-1',
        'group-1',
        'reply',
        undefined,
        quote,
      ),
    ).resolves.toEqual({ messageId: null });
    expect(messageStore.create).not.toHaveBeenCalled();
    await service.sendMessage(
      'user-a',
      'account-1',
      'group-1',
      'reply',
      undefined,
      quote,
    );
    expect(connector.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ threadType: 'GROUP', quote }),
    );
    expect(messageStore.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        zaloMessageId: 'confirmed',
        quotedMessage: quote,
      }),
    });
  });

  it('stores provider quote fields from listener and upgrades a previously sent row without erasing IDs', async () => {
    const quoteData = {
      content: 'original',
      msgType: 'webchat',
      propertyExt: {},
      uidFrom: 'peer-1',
      msgId: 'msg-1',
      cliMsgId: 'cli-1',
      ts: '1700000000000',
      ttl: 0,
    };
    await service.ingest(
      incoming({ quoteData, quotedMessage: { msgId: 'earlier' } }),
    );
    expect(messageStore.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        quoteData,
        quotedMessage: { msgId: 'earlier' },
      }),
    });
    messageStore.create.mockRejectedValue(uniqueViolation());
    await service.ingest(
      incoming({ quoteData, clientMessageId: null, senderId: null }),
    );
    expect(messageStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          quoteData: { equals: Prisma.DbNull },
        }),
        data: expect.objectContaining({ quoteData }),
      }),
    );
    const upgrade = messageStore.updateMany.mock.calls.at(-1)?.[0].data;
    expect(upgrade.clientMessageId).toBeUndefined();
    expect(upgrade.senderId).toBeUndefined();
  });

  describe('sending a file', () => {
    const connected = {
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    };
    const attachment = {
      buffer: Buffer.from('hello'),
      filename: 'bao-gia.pdf',
      contentType: 'application/pdf',
    };

    beforeEach(() => {
      accountStore.findFirst.mockResolvedValue(connected);
      conversationStore.findUnique.mockResolvedValue({
        id: 'conversation-1',
        threadType: 'USER',
      });
      connector.sendMessage.mockResolvedValue({ messageId: 'msg-9' });
    });

    it('forwards the file to the live session', async () => {
      await service.sendMessage(
        'user-a',
        'account-1',
        'peer-1',
        '',
        attachment,
      );

      expect(connector.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ text: '', attachment }),
      );
    });

    it('stores a placeholder until Zalo echoes back its own url', async () => {
      await service.sendMessage(
        'user-a',
        'account-1',
        'peer-1',
        '',
        attachment,
      );

      expect(messageStore.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          zaloMessageId: 'msg-9',
          isFromSelf: true,
          body: null,
          attachment: {
            pendingUpload: true,
            title: 'bao-gia.pdf',
            contentType: 'application/pdf',
            size: 5,
          },
        }),
      });
      expect(conversationStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            lastMessage: '[Tệp] bao-gia.pdf',
          }),
        }),
      );
    });

    it('swaps the placeholder for the real payload when the echo arrives', async () => {
      messageStore.create.mockRejectedValue(uniqueViolation());

      await service.ingest(
        incoming({
          isSelf: true,
          messageType: 'chat.photo',
          body: null,
          attachment: { title: 'anh.jpg', href: 'https://cdn.zalo/anh.jpg' },
        }),
      );

      expect(messageStore.updateMany).toHaveBeenCalledWith({
        where: {
          conversationId: 'conversation-1',
          zaloMessageId: 'msg-1',
          attachment: { path: '$.pendingUpload', equals: true },
        },
        data: {
          attachment: { title: 'anh.jpg', href: 'https://cdn.zalo/anh.jpg' },
          messageType: 'chat.photo',
        },
      });
    });

    it('leaves a plain text redelivery alone', async () => {
      messageStore.create.mockRejectedValue(uniqueViolation());

      await service.ingest(incoming());

      expect(messageStore.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('recalling a message', () => {
    function undoEvent(overrides: Record<string, unknown> = {}) {
      return {
        userId: 'user-a',
        connectionId: CONNECTION_ID,
        threadId: 'peer-1',
        threadType: 'USER' as const,
        messageId: 'msg-1',
        clientMessageId: 'cli-1',
        isSelf: true,
        undoneAt: new Date('2026-10-04T10:00:00.000Z'),
        ...overrides,
      };
    }

    it('flags the recalled message and rewrites the chat-list preview', async () => {
      await service.ingestUndo(undoEvent());

      expect(messageStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            zaloMessageId: 'msg-1',
            undoneAt: null,
          }),
          data: { undoneAt: new Date('2026-10-04T10:00:00.000Z') },
        }),
      );
      expect(conversationStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { lastMessage: '[Tin nhắn đã được thu hồi]' },
        }),
      );
    });

    it('ignores a recall for a message we never stored', async () => {
      messageStore.updateMany.mockResolvedValue({ count: 0 });

      await service.ingestUndo(undoEvent());

      expect(conversationStore.updateMany).not.toHaveBeenCalled();
    });

    it('treats a replayed chat.undo record as a recall, not a message', async () => {
      // `old_messages` does not split undos out the way the live listener does.
      await service.ingest(
        incoming({
          messageId: 'undo-record',
          messageType: 'chat.undo',
          body: null,
          attachment: { deleteMsg: 1, globalMsgId: 777 },
        }),
      );

      expect(messageStore.create).not.toHaveBeenCalled();
      expect(messageStore.updateMany).toHaveBeenCalledWith({
        where: {
          conversationId: 'conversation-1',
          zaloMessageId: '777',
          undoneAt: null,
        },
        data: { undoneAt: expect.any(Date) },
      });
    });

    it('flags the target message as deleted for a chat.delete record, without removing it', async () => {
      // zca-js has no dedicated event for this one (only `deleteMsg` payloads
      // become its own `undo` event) — it always arrives as a plain message.
      // `deletedAt` hides it from every read query; the row itself, and its
      // content, stay in the database. Matched by either id field since it
      // isn't reliably known which one names the real target.
      await service.ingest(
        incoming({
          messageId: 'delete-record',
          messageType: 'chat.delete',
          body: null,
          attachment: [
            {
              type: 1,
              actionType: 0,
              uidFrom: '114252519489819174',
              uidTo: '2741374710241913784',
              clientDelMsgId: 1791456250988,
              globalDelMsgId: 8351881711064,
              destId: '2741374710241913784',
            },
          ],
        }),
      );

      expect(messageStore.create).not.toHaveBeenCalled();
      expect(messageStore.deleteMany).not.toHaveBeenCalled();
      expect(messageStore.updateMany).toHaveBeenCalledWith({
        where: {
          conversationId: 'conversation-1',
          deletedAt: null,
          OR: [
            { zaloMessageId: '8351881711064' },
            { clientMessageId: '1791456250988' },
          ],
        },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('never creates a visible message for a chat.delete record, even with no resolvable target', async () => {
      await service.ingest(
        incoming({
          messageId: 'delete-record-2',
          messageType: 'chat.delete',
          body: null,
          attachment: [{ type: 1, actionType: 0 }],
        }),
      );

      expect(messageStore.create).not.toHaveBeenCalled();
      expect(messageStore.updateMany).not.toHaveBeenCalled();
    });

    it('recalls through the live session and flags the row', async () => {
      messageStore.findFirst.mockResolvedValue({
        id: 'row-1',
        zaloMessageId: 'msg-1',
        clientMessageId: 'cli-1',
        isFromSelf: true,
        undoneAt: null,
        conversation: {
          id: 'conversation-1',
          threadId: 'peer-1',
          threadType: 'USER',
          account: { connectionId: CONNECTION_ID, status: 'CONNECTED' },
        },
      });

      await service.undoMessage('user-a', 'row-1');

      expect(connector.undoMessage).toHaveBeenCalledWith({
        connectionId: CONNECTION_ID,
        threadId: 'peer-1',
        threadType: 'USER',
        messageId: 'msg-1',
        clientMessageId: 'cli-1',
      });
      expect(messageStore.update).toHaveBeenCalledWith({
        where: { id: 'row-1' },
        data: { undoneAt: expect.any(Date) },
      });
    });

    it('refuses to recall a message somebody else sent', async () => {
      messageStore.findFirst.mockResolvedValue({
        id: 'row-1',
        zaloMessageId: 'msg-1',
        clientMessageId: 'cli-1',
        isFromSelf: false,
        undoneAt: null,
        conversation: {
          id: 'conversation-1',
          threadId: 'peer-1',
          threadType: 'USER',
          account: { connectionId: CONNECTION_ID, status: 'CONNECTED' },
        },
      });

      await expect(service.undoMessage('user-a', 'row-1')).rejects.toThrow(
        'Chỉ thu hồi được tin nhắn do bạn gửi.',
      );
      expect(connector.undoMessage).not.toHaveBeenCalled();
    });

    it('explains itself when the stored message predates cliMsgId', async () => {
      messageStore.findFirst.mockResolvedValue({
        id: 'row-1',
        zaloMessageId: 'msg-1',
        clientMessageId: null,
        isFromSelf: true,
        undoneAt: null,
        conversation: {
          id: 'conversation-1',
          threadId: 'peer-1',
          threadType: 'USER',
          account: { connectionId: CONNECTION_ID, status: 'CONNECTED' },
        },
      });

      await expect(service.undoMessage('user-a', 'row-1')).rejects.toThrow(
        'thiếu thông tin để thu hồi',
      );
    });

    it('is idempotent for a message already recalled', async () => {
      messageStore.findFirst.mockResolvedValue({
        id: 'row-1',
        zaloMessageId: 'msg-1',
        clientMessageId: 'cli-1',
        isFromSelf: true,
        undoneAt: new Date('2026-10-04T10:00:00.000Z'),
        conversation: {
          id: 'conversation-1',
          threadId: 'peer-1',
          threadType: 'USER',
          account: { connectionId: CONNECTION_ID, status: 'CONNECTED' },
        },
      });

      await expect(service.undoMessage('user-a', 'row-1')).resolves.toEqual({
        undoneAt: '2026-10-04T10:00:00.000Z',
      });
      expect(connector.undoMessage).not.toHaveBeenCalled();
    });

    it("rejects a message that is not the caller's", async () => {
      messageStore.findFirst.mockResolvedValue(null);

      await expect(service.undoMessage('user-a', 'row-1')).rejects.toThrow(
        'Không tìm thấy tin nhắn.',
      );
    });
  });

  describe('seen receipts', () => {
    function seenEvent(overrides: Record<string, unknown> = {}) {
      return {
        userId: 'user-a',
        connectionId: CONNECTION_ID,
        threadId: 'peer-1',
        threadType: 'USER' as const,
        messageId: 'msg-1',
        seenUids: null,
        seenAt: new Date('2026-10-08T10:00:00.000Z'),
        ...overrides,
      };
    }

    it('stamps the conversation with the newest message the peer has seen', async () => {
      await service.ingestSeen(seenEvent());

      expect(conversationStore.findFirst).toHaveBeenCalledWith({
        where: {
          threadId: 'peer-1',
          account: { connectionId: CONNECTION_ID, userId: 'user-a' },
        },
        select: { id: true },
      });
      expect(conversationStore.update).toHaveBeenCalledWith({
        where: { id: 'conversation-1' },
        data: {
          peerSeenMessageId: 'msg-1',
          peerSeenAt: new Date('2026-10-08T10:00:00.000Z'),
        },
      });
      expect(seenByStore.upsert).not.toHaveBeenCalled();
    });

    it('does nothing when the thread belongs to no known conversation', async () => {
      conversationStore.findFirst.mockResolvedValue(null);

      await expect(service.ingestSeen(seenEvent())).resolves.toBeUndefined();
      expect(conversationStore.update).not.toHaveBeenCalled();
    });

    it('records one seen-by row per member for a group receipt', async () => {
      connector.fetchGroupMembers.mockResolvedValue([
        { id: 'uid-1', name: 'Thành viên A', avatarUrl: 'https://a.png' },
        { id: 'uid-2', name: 'Thành viên B', avatarUrl: null },
      ]);

      await service.ingestSeen(
        seenEvent({
          threadType: 'GROUP',
          threadId: 'group-1',
          seenUids: ['uid-1', 'uid-2'],
        }),
      );

      expect(connector.fetchGroupMembers).toHaveBeenCalledWith(
        CONNECTION_ID,
        'group-1',
      );
      expect(seenByStore.upsert).toHaveBeenCalledTimes(2);
      expect(seenByStore.upsert).toHaveBeenCalledWith({
        where: {
          conversationId_memberId: {
            conversationId: 'conversation-1',
            memberId: 'uid-1',
          },
        },
        create: {
          conversationId: 'conversation-1',
          memberId: 'uid-1',
          memberName: 'Thành viên A',
          avatarUrl: 'https://a.png',
          seenMessageId: 'msg-1',
          seenAt: new Date('2026-10-08T10:00:00.000Z'),
        },
        update: {
          memberName: 'Thành viên A',
          avatarUrl: 'https://a.png',
          seenMessageId: 'msg-1',
          seenAt: new Date('2026-10-08T10:00:00.000Z'),
        },
      });
    });

    it('stores a group seen-by row with no label when the member lookup fails', async () => {
      connector.fetchGroupMembers.mockResolvedValue(null);

      await service.ingestSeen(
        seenEvent({
          threadType: 'GROUP',
          threadId: 'group-2',
          seenUids: ['uid-1'],
        }),
      );

      expect(seenByStore.upsert).toHaveBeenCalledWith({
        where: {
          conversationId_memberId: {
            conversationId: 'conversation-1',
            memberId: 'uid-1',
          },
        },
        create: expect.objectContaining({
          memberName: null,
          avatarUrl: null,
        }),
        update: expect.objectContaining({
          memberName: null,
          avatarUrl: null,
        }),
      });
    });
  });

  describe('contacts', () => {
    const connectedAccount = {
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    };

    describe('searchContactByPhone', () => {
      it("resolves the contact and this nick's friend status", async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.findContactByPhone.mockResolvedValue({
          userId: 'uid-9',
          displayName: 'Nguyễn Văn X',
          avatarUrl: 'https://x.png',
          friendshipStatus: 'NONE',
        });
        connector.getFriendRequestStatus.mockResolvedValue({
          isFriend: false,
          isRequested: true,
          isRequesting: false,
        });

        await expect(
          service.searchContactByPhone('user-a', 'account-1', '0901234567'),
        ).resolves.toEqual({
          userId: 'uid-9',
          displayName: 'Nguyễn Văn X',
          avatarUrl: 'https://x.png',
          isFriend: false,
          isRequested: true,
          isRequesting: false,
        });
        expect(connector.findContactByPhone).toHaveBeenCalledWith(
          CONNECTION_ID,
          '0901234567',
        );
        expect(connector.getFriendRequestStatus).toHaveBeenCalledWith(
          CONNECTION_ID,
          'uid-9',
        );
      });

      it('defaults the friend status to false when the lookup fails', async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.findContactByPhone.mockResolvedValue({
          userId: 'uid-9',
          displayName: null,
          avatarUrl: null,
          friendshipStatus: 'NONE',
        });
        connector.getFriendRequestStatus.mockResolvedValue(null);

        await expect(
          service.searchContactByPhone('user-a', 'account-1', '0901234567'),
        ).resolves.toEqual(
          expect.objectContaining({
            isFriend: false,
            isRequested: false,
            isRequesting: false,
          }),
        );
      });

      it('rejects when no Zalo user has that phone number', async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.findContactByPhone.mockResolvedValue(null);

        await expect(
          service.searchContactByPhone('user-a', 'account-1', '0901234567'),
        ).rejects.toThrow(
          'Không tìm thấy người dùng Zalo với số điện thoại này.',
        );
      });

      it('refuses to search from a nick that is not connected', async () => {
        accountStore.findFirst.mockResolvedValue({
          id: 'account-1',
          connectionId: null,
          status: 'DISCONNECTED',
        });

        await expect(
          service.searchContactByPhone('user-a', 'account-1', '0901234567'),
        ).rejects.toThrow('Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.');
      });
    });

    describe('sendFriendRequest', () => {
      it('sends with the caller-supplied message', async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.sendFriendRequest.mockResolvedValue('sent');

        await expect(
          service.sendFriendRequest(
            'user-a',
            'account-1',
            'uid-9',
            'Chào bạn!',
          ),
        ).resolves.toEqual({ outcome: 'sent' });
        expect(connector.sendFriendRequest).toHaveBeenCalledWith(
          CONNECTION_ID,
          'uid-9',
          'Chào bạn!',
        );
      });

      it('falls back to the default greeting when no message is given', async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.sendFriendRequest.mockResolvedValue('sent');

        await service.sendFriendRequest('user-a', 'account-1', 'uid-9');

        expect(connector.sendFriendRequest).toHaveBeenCalledWith(
          CONNECTION_ID,
          'uid-9',
          'Xin chào, mình kết bạn nhé!',
        );
      });

      it('surfaces a non-"sent" outcome instead of throwing', async () => {
        accountStore.findFirst.mockResolvedValue(connectedAccount);
        connector.sendFriendRequest.mockResolvedValue('already_friends');

        await expect(
          service.sendFriendRequest('user-a', 'account-1', 'uid-9'),
        ).resolves.toEqual({ outcome: 'already_friends' });
      });

      it('refuses to send from a nick that is not connected', async () => {
        accountStore.findFirst.mockResolvedValue({
          id: 'account-1',
          connectionId: null,
          status: 'DISCONNECTED',
        });

        await expect(
          service.sendFriendRequest('user-a', 'account-1', 'uid-9'),
        ).rejects.toThrow('Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.');
        expect(connector.sendFriendRequest).not.toHaveBeenCalled();
      });
    });

    describe('openDirectConversation', () => {
      it('opens a thread with someone this nick has not added', async () => {
        accountStore.findFirst.mockResolvedValue({
          ...connectedAccount,
          externalUserId: 'own-uid',
        });
        conversationStore.findUnique.mockResolvedValue(null);
        connector.fetchThreadProfile.mockResolvedValue({
          displayName: 'Người lạ',
          avatarUrl: 'https://stranger.png',
        });
        conversationStore.upsert.mockResolvedValue({
          id: 'conversation-9',
          displayName: 'Người lạ',
        });

        await expect(
          service.openDirectConversation('user-a', 'account-1', 'uid-9'),
        ).resolves.toEqual({
          conversationId: 'conversation-9',
          threadId: 'uid-9',
          displayName: 'Người lạ',
        });
        expect(connector.getFriendRequestStatus).not.toHaveBeenCalled();
        expect(connector.sendFriendRequest).not.toHaveBeenCalled();
        expect(conversationStore.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({
              accountId: 'account-1',
              threadId: 'uid-9',
              threadType: 'USER',
              displayName: 'Người lạ',
              avatarUrl: 'https://stranger.png',
            }),
          }),
        );
      });

      it('still opens the thread when the profile lookup comes back empty', async () => {
        accountStore.findFirst.mockResolvedValue({
          ...connectedAccount,
          externalUserId: 'own-uid',
        });
        conversationStore.findUnique.mockResolvedValue(null);
        connector.fetchThreadProfile.mockResolvedValue(null);
        conversationStore.upsert.mockResolvedValue({
          id: 'conversation-9',
          displayName: 'Khách lẻ',
        });

        await expect(
          service.openDirectConversation(
            'user-a',
            'account-1',
            'uid-9',
            'Khách lẻ',
          ),
        ).resolves.toMatchObject({ conversationId: 'conversation-9' });
        expect(conversationStore.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ displayName: 'Khách lẻ' }),
          }),
        );
      });

      it('touches an existing thread so the inbox list keeps showing it', async () => {
        accountStore.findFirst.mockResolvedValue({
          ...connectedAccount,
          externalUserId: 'own-uid',
        });
        conversationStore.findUnique.mockResolvedValue({
          id: 'conversation-9',
          threadType: 'USER',
          displayName: 'Tên đã lưu',
          avatarUrl: 'https://stored.png',
        });
        connector.fetchThreadProfile.mockResolvedValue({
          displayName: 'Tên mới',
          avatarUrl: 'https://new.png',
        });
        conversationStore.upsert.mockResolvedValue({
          id: 'conversation-9',
          displayName: 'Tên đã lưu',
        });

        await service.openDirectConversation('user-a', 'account-1', 'uid-9');

        const { update } = conversationStore.upsert.mock.calls.at(-1)![0];
        expect(update.updatedAt).toBeInstanceOf(Date);
        expect(update).not.toHaveProperty('displayName');
        expect(update).not.toHaveProperty('avatarUrl');
      });

      it('refuses a thread id that is really a group', async () => {
        accountStore.findFirst.mockResolvedValue({
          ...connectedAccount,
          externalUserId: 'own-uid',
        });
        conversationStore.findUnique.mockResolvedValue({
          id: 'conversation-9',
          threadType: 'GROUP',
          displayName: null,
          avatarUrl: null,
        });

        await expect(
          service.openDirectConversation('user-a', 'account-1', 'group-1'),
        ).rejects.toMatchObject({
          response: expect.objectContaining({
            error: 'ZALO_THREAD_TYPE_CONFLICT',
          }),
        });
        expect(conversationStore.upsert).not.toHaveBeenCalled();
      });

      it('refuses to open a chat with the nick itself', async () => {
        accountStore.findFirst.mockResolvedValue({
          ...connectedAccount,
          externalUserId: 'own-uid',
        });

        await expect(
          service.openDirectConversation('user-a', 'account-1', 'own-uid'),
        ).rejects.toMatchObject({
          response: expect.objectContaining({ error: 'ZALO_SELF_THREAD' }),
        });
        expect(conversationStore.upsert).not.toHaveBeenCalled();
      });

      it('refuses from a nick that is not connected', async () => {
        accountStore.findFirst.mockResolvedValue({
          id: 'account-1',
          connectionId: null,
          status: 'DISCONNECTED',
          externalUserId: 'own-uid',
        });

        await expect(
          service.openDirectConversation('user-a', 'account-1', 'uid-9'),
        ).rejects.toThrow('Nick Zalo chưa kết nối. Vui lòng quét lại mã QR.');
        expect(conversationStore.upsert).not.toHaveBeenCalled();
      });
    });
  });

  describe('deleting only for this Zalo account', () => {
    const row = {
      id: 'row-1',
      conversationId: 'conversation-1',
      zaloMessageId: 'msg-1',
      clientMessageId: 'cli-1',
      senderId: 'peer-1',
      hiddenForSelfAt: null,
      sentAt: new Date('2026-10-09T00:00:00.000Z'),
      conversation: {
        threadId: 'peer-1',
        threadType: 'USER',
        account: { connectionId: CONNECTION_ID, status: 'CONNECTED' },
      },
    };
    it('keeps original content and hides it only after provider acknowledgment', async () => {
      messageStore.findFirst
        .mockResolvedValueOnce(row)
        .mockResolvedValueOnce(null);
      const result = await service.deleteMessageForMe('user-a', 'row-1');
      expect(connector.deleteMessageForMe).toHaveBeenCalledWith({
        connectionId: CONNECTION_ID,
        threadId: 'peer-1',
        threadType: 'USER',
        messageId: 'msg-1',
        clientMessageId: 'cli-1',
        senderId: 'peer-1',
      });
      expect(messageStore.update).toHaveBeenCalledWith({
        where: { id: 'row-1' },
        data: { hiddenForSelfAt: expect.any(Date) },
      });
      expect(result.hiddenForSelfAt).toEqual(expect.any(String));
      expect(messageStore.update.mock.calls[0][0].data).not.toHaveProperty(
        'body',
      );
    });
    it('does not hide anything when Zalo rejects or the account is offline', async () => {
      messageStore.findFirst.mockResolvedValue(row);
      connector.deleteMessageForMe.mockRejectedValue(new Error('rejected'));
      await expect(
        service.deleteMessageForMe('user-a', 'row-1'),
      ).rejects.toThrow('rejected');
      expect(messageStore.update).not.toHaveBeenCalled();
      messageStore.findFirst.mockResolvedValue({
        ...row,
        conversation: {
          ...row.conversation,
          account: { status: 'DISCONNECTED', connectionId: null },
        },
      });
      await expect(
        service.deleteMessageForMe('user-a', 'row-1'),
      ).rejects.toMatchObject({ status: 503 });
      expect(connector.deleteMessageForMe).toHaveBeenCalledTimes(1);
    });
  });

  describe('syncAccount', () => {
    const connected = {
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
      timelineCursorUser: null,
      timelineCursorGroup: null,
      timelineExhaustedUser: false,
      timelineExhaustedGroup: false,
    };

    beforeEach(() => {
      accountStore.findFirst.mockResolvedValue(connected);
      connector.listGroups.mockResolvedValue([]);
      connector.fetchRecentInbox.mockResolvedValue({
        threads: [],
        messages: [],
      });
      connector.fetchOldMessages.mockResolvedValue([]);
    });

    it("refreshes each group's name and avatar and reports the per-group pass", async () => {
      connector.fetchRecentInbox.mockResolvedValue({
        threads: [
          {
            threadId: 'group-1',
            threadType: 'GROUP',
            lastMessageId: '100',
          },
        ],
        messages: [],
      });
      connector.listGroups.mockResolvedValue([
        {
          threadId: 'group-1',
          displayName: 'Nhóm A',
          avatarUrl: 'https://example.com/group.jpg',
          memberCount: 42,
        },
      ]);
      conversationStore.findMany.mockResolvedValueOnce([
        { threadId: 'group-1' },
      ]);

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result).toEqual(
        expect.objectContaining({
          accountId: 'account-1',
          groupsSynced: 1,
          directChatHistorySupported: true,
          failures: [],
        }),
      );
      expect(accountStore.update).toHaveBeenCalledWith({
        where: { id: 'account-1' },
        data: {
          lastSyncedAt: expect.any(Date),
          timelineCursorUser: null,
          timelineCursorGroup: null,
          timelineExhaustedUser: false,
          timelineExhaustedGroup: false,
        },
      });
      // A group's name and avatar drift, so the sync refreshes them.
      expect(conversationStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            displayName: 'Nhóm A',
            avatarUrl: 'https://example.com/group.jpg',
            groupMemberCount: 42,
            groupMetadataSyncedAt: expect.any(Date),
          },
        }),
      );
    });

    it('skips the Zalo group directory while cached metadata is fresh', async () => {
      conversationStore.findMany.mockResolvedValueOnce([]);

      await service.syncAccount('user-a', 'account-1');

      expect(connector.listGroups).not.toHaveBeenCalled();
    });

    it('refreshes an existing message group even when it is absent from recent inbox', async () => {
      conversationStore.findMany.mockResolvedValueOnce([
        { threadId: 'older-group' },
      ]);
      connector.listGroups.mockResolvedValue([
        {
          threadId: 'older-group',
          displayName: 'Nhóm cũ',
          avatarUrl: 'https://example.com/older.jpg',
          memberCount: 7,
        },
      ]);

      await service.syncAccount('user-a', 'account-1');

      expect(conversationStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ threadId: 'older-group' }),
          data: expect.objectContaining({ groupMemberCount: 7 }),
        }),
      );
      expect(connector.listGroups).toHaveBeenCalledWith(CONNECTION_ID, [
        'older-group',
      ]);
    });

    it('loads the current USER and GROUP inbox before historical backfill', async () => {
      connector.fetchRecentInbox.mockResolvedValue({
        threads: [
          { threadId: 'peer-1', threadType: 'USER', lastMessageId: '101' },
          { threadId: 'group-1', threadType: 'GROUP', lastMessageId: '102' },
        ],
        messages: [
          incoming({ threadId: 'peer-1', messageId: '101' }),
          incoming({
            threadId: 'group-1',
            threadType: 'GROUP',
            messageId: '102',
          }),
        ],
      });

      const result = await service.syncAccount('user-a', 'account-1');

      expect(connector.fetchRecentInbox).toHaveBeenCalledWith(CONNECTION_ID);
      expect(result).toEqual(
        expect.objectContaining({
          threadsDiscovered: 2,
          groupsSynced: 1,
          messagesSynced: 2,
        }),
      );
      expect(
        connector.fetchOldMessages.mock.invocationCallOrder[0],
      ).toBeGreaterThan(connector.fetchRecentInbox.mock.invocationCallOrder[0]);
    });

    it('does not turn group membership into inbox conversations', async () => {
      connector.listGroups.mockResolvedValue([
        {
          threadId: 'old-group',
          displayName: 'Nhóm cũ',
          avatarUrl: null,
          memberCount: 2,
        },
      ]);

      await service.syncAccount('user-a', 'account-1');

      expect(conversationStore.upsert).not.toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ threadId: 'old-group' }),
        }),
      );
    });

    // Group history used to come from a dedicated `api/group/history` REST
    // pull that Zalo has since retired (every call 404s now). It now comes
    // from the same account-wide websocket timeline walk that already
    // covers 1-1 chats — this just checks that walk reaches GROUP threads.
    it('pulls group history from the websocket timeline, not a per-group REST call', async () => {
      connector.fetchOldMessages.mockImplementation(
        (_connectionId, threadType, cursor) =>
          threadType === 'GROUP' && !cursor
            ? Promise.resolve([
                incoming({
                  threadId: 'group-1',
                  threadType: 'GROUP',
                  messageId: 'm1',
                }),
              ])
            : Promise.resolve([]),
      );

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.messagesSynced).toBe(1);
      expect(result.failures).toEqual([]);
    });

    it('does not re-count timeline history it already holds', async () => {
      connector.fetchOldMessages.mockImplementation(
        (_connectionId, threadType) =>
          threadType === 'GROUP'
            ? Promise.resolve([
                incoming({
                  threadId: 'group-1',
                  threadType: 'GROUP',
                  messageId: 'm1',
                }),
              ])
            : Promise.resolve([]),
      );
      messageStore.create.mockRejectedValue(uniqueViolation());

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.messagesSynced).toBe(0);
    });

    it('keeps going when one group fails and records the failure', async () => {
      connector.fetchRecentInbox.mockResolvedValue({
        threads: [
          { threadId: 'group-1', threadType: 'GROUP', lastMessageId: '1' },
          { threadId: 'group-2', threadType: 'GROUP', lastMessageId: '2' },
        ],
        messages: [],
      });
      connector.listGroups.mockResolvedValue([
        {
          threadId: 'group-1',
          displayName: 'Nhóm A',
          avatarUrl: null,
          memberCount: 2,
        },
        {
          threadId: 'group-2',
          displayName: 'Nhóm B',
          avatarUrl: null,
          memberCount: 3,
        },
      ]);
      conversationStore.findMany.mockResolvedValueOnce([
        { threadId: 'group-1' },
        { threadId: 'group-2' },
      ]);
      conversationStore.updateMany.mockImplementation((args) =>
        args.data?.displayName === 'Nhóm A'
          ? Promise.reject(new Error('Zalo từ chối'))
          : Promise.resolve({ count: 1 }),
      );

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.groupsSynced).toBe(2);
      expect(result.failures).toEqual([
        { threadId: 'group-1', message: 'Zalo từ chối' },
      ]);
    });

    it('fills in names for threads the listener left unnamed', async () => {
      conversationStore.findMany.mockResolvedValue([
        { id: 'conversation-9', threadId: 'peer-9', threadType: 'USER' },
      ]);

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.profilesRefreshed).toBe(1);
      expect(conversationStore.update).toHaveBeenCalledWith({
        where: { id: 'conversation-9' },
        data: {
          displayName: 'Khách A',
          avatarUrl: 'https://example.com/a.jpg',
        },
      });
    });

    it('leaves an unnamed thread alone when the lookup returns nothing', async () => {
      conversationStore.findMany.mockResolvedValue([
        { id: 'conversation-9', threadId: 'peer-9', threadType: 'USER' },
      ]);
      connector.fetchThreadProfile.mockResolvedValue(null);

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.profilesRefreshed).toBe(0);
      expect(conversationStore.update).not.toHaveBeenCalled();
    });

    it('refuses to sync a nick that is not connected', async () => {
      accountStore.findFirst.mockResolvedValue({
        ...connected,
        status: 'EXPIRED',
      });

      await expect(service.syncAccount('user-a', 'account-1')).rejects.toThrow(
        'hết hạn',
      );
      expect(connector.listGroups).not.toHaveBeenCalled();
    });

    // See `zalo-connection-status.ts`: a reconnecting nick is still synced.
    it('still syncs a nick that is reconnecting', async () => {
      accountStore.findFirst.mockResolvedValue({
        ...connected,
        status: 'RECONNECTING',
      });

      await expect(
        service.syncAccount('user-a', 'account-1'),
      ).resolves.toBeDefined();
      expect(connector.fetchOldMessages).toHaveBeenCalled();
    });

    it('refuses to sync a nick owned by someone else', async () => {
      accountStore.findFirst.mockResolvedValue(null);

      await expect(service.syncAccount('user-a', 'account-1')).rejects.toThrow(
        'Không tìm thấy nick Zalo.',
      );
    });

    it('walks the websocket timeline for 1-1 chats as well as groups', async () => {
      connector.fetchOldMessages.mockImplementation((_c, threadType, cursor) =>
        Promise.resolve(
          threadType === 'USER' && cursor === null
            ? [
                incoming({ threadId: 'peer-1', messageId: 'u1' }),
                incoming({ threadId: 'peer-2', messageId: 'u2' }),
              ]
            : [],
        ),
      );

      const result = await service.syncAccount('user-a', 'account-1');

      expect(connector.fetchOldMessages).toHaveBeenCalledWith(
        CONNECTION_ID,
        'USER',
        null,
      );
      expect(connector.fetchOldMessages).toHaveBeenCalledWith(
        CONNECTION_ID,
        'GROUP',
        null,
      );
      expect(result.directChatHistorySupported).toBe(true);
      expect(result.threadsDiscovered).toBe(2);
      expect(result.messagesSynced).toBe(2);
    });

    it('pages back using the oldest message of each page', async () => {
      connector.fetchOldMessages.mockImplementation(
        (_c, threadType, cursor) => {
          if (threadType !== 'USER') return Promise.resolve([]);
          if (cursor === null) {
            return Promise.resolve([
              incoming({
                messageId: '200',
                sentAt: new Date('2026-10-03T10:00:00.000Z'),
              }),
              incoming({
                messageId: '100',
                sentAt: new Date('2026-10-02T10:00:00.000Z'),
              }),
            ]);
          }
          return Promise.resolve([]);
        },
      );

      await service.syncAccount('user-a', 'account-1');

      expect(connector.fetchOldMessages).toHaveBeenCalledWith(
        CONNECTION_ID,
        'USER',
        '100',
      );
    });

    it('stops paging when Zalo repeats the page instead of going older', async () => {
      connector.fetchOldMessages.mockImplementation((_c, threadType) =>
        Promise.resolve(
          threadType === 'USER' ? [incoming({ messageId: 'same' })] : [],
        ),
      );

      await service.syncAccount('user-a', 'account-1');

      // First call with null, one more with the cursor, then it gives up —
      // without the guard this would burn the whole page budget.
      const userCalls = connector.fetchOldMessages.mock.calls.filter(
        (call) => call[1] === 'USER',
      );
      expect(userCalls).toHaveLength(2);
    });

    it('stops backfilling once it reaches messages older than the 30-day window', async () => {
      const withinWindow = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
      const pastWindow = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      connector.fetchOldMessages.mockImplementation(
        (_c, threadType, cursor) => {
          if (threadType !== 'USER') return Promise.resolve([]);
          if (cursor === null) {
            return Promise.resolve([
              incoming({ messageId: '300', sentAt: withinWindow }),
              incoming({ messageId: '200', sentAt: pastWindow }),
            ]);
          }
          // Would keep going if the window didn't stop it first.
          return Promise.resolve([incoming({ messageId: '100' })]);
        },
      );

      await service.syncAccount('user-a', 'account-1');

      const userCalls = connector.fetchOldMessages.mock.calls.filter(
        (call) => call[1] === 'USER',
      );
      expect(userCalls).toHaveLength(1);
      expect(accountStore.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ timelineExhaustedUser: false }),
        }),
      );
    });

    it('records a timeline failure without aborting the group pass', async () => {
      connector.fetchOldMessages.mockRejectedValue(new Error('ws đóng'));
      connector.fetchRecentInbox.mockResolvedValue({
        threads: [
          { threadId: 'group-1', threadType: 'GROUP', lastMessageId: '1' },
        ],
        messages: [],
      });
      connector.listGroups.mockResolvedValue([
        {
          threadId: 'group-1',
          displayName: 'Nhóm A',
          avatarUrl: null,
          memberCount: 2,
        },
      ]);
      conversationStore.findMany.mockResolvedValueOnce([
        { threadId: 'group-1' },
      ]);

      const result = await service.syncAccount('user-a', 'account-1');

      expect(result.failures).toEqual([
        { threadId: 'timeline:USER', message: 'ws đóng' },
        { threadId: 'timeline:GROUP', message: 'ws đóng' },
      ]);
      expect(result.groupsSynced).toBe(1);
    });

    it('skips offline nicks when syncing every nick of a user', async () => {
      accountStore.findMany.mockResolvedValue([
        { id: 'account-1', status: 'CONNECTED' },
        { id: 'account-2', status: 'EXPIRED' },
      ]);

      const result = await service.syncAccounts('user-a');

      expect(result.results).toHaveLength(1);
      expect(result.skipped).toEqual(['account-2']);
    });

    it('isolates per-nick errors when syncing every nick of a user', async () => {
      accountStore.findMany.mockResolvedValue([
        { id: 'account-1', status: 'CONNECTED' },
        { id: 'account-2', status: 'CONNECTED' },
      ]);
      const spy = jest
        .spyOn(service, 'syncAccount')
        .mockResolvedValueOnce({
          accountId: 'account-1',
          groupsSynced: 0,
          threadsDiscovered: 1,
          messagesSynced: 2,
          profilesRefreshed: 0,
          aliasesSynced: 0,
          syncedAt: new Date().toISOString(),
          directChatHistorySupported: true,
          failures: [],
        })
        .mockRejectedValueOnce(new Error('ZALO_SYNC_COOLDOWN'));

      const result = await service.syncAccounts('user-a');

      expect(spy).toHaveBeenCalledTimes(2);
      expect(result.results).toHaveLength(2);
      expect(result.results[0].messagesSynced).toBe(2);
      expect(result.results[1].failures).toEqual([
        { threadId: 'account-sync', message: 'ZALO_SYNC_COOLDOWN' },
      ]);
    });
  });

  it('leaves the local write to the listener echo when no message id came back', async () => {
    accountStore.findFirst.mockResolvedValue({
      id: 'account-1',
      connectionId: CONNECTION_ID,
      status: 'CONNECTED',
    });
    conversationStore.findUnique.mockResolvedValue({
      id: 'conversation-1',
      threadType: 'USER',
    });
    connector.sendMessage.mockResolvedValue({ messageId: null });

    await service.sendMessage('user-a', 'account-1', 'peer-1', 'xin chào');

    expect(messageStore.create).not.toHaveBeenCalled();
  });
});
