import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ZaloInboxStateService,
  isMuted,
  projectReceipts,
} from './zalo-inbox-state.service';
import { ZaloConversationPreferencesDto } from './dto/zalo-conversation-preferences.dto';
import { ZaloConfirmedSendPersistenceError } from '../zalo-personal/zalo-send-confirmation';
import { ZaloUpstreamHttpError } from '../zalo-personal/zalo-http-transport';

function harness() {
  const prefs = new Map<string, any>();
  const attempts = new Map<string, any>();
  const receipts: any[] = [];
  const convo = {
    id: 'c',
    accountId: 'a',
    threadId: 'peer',
    threadType: 'USER',
    account: { userId: 'u', status: 'CONNECTED', connectionId: 's' },
  };
  const key = (v: any) => `${v.userId}:${v.conversationId}`;
  const prisma = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'c' }]),
    $transaction: jest.fn(),
    zaloConversation: {
      findFirst: jest.fn(async ({ where }) =>
        where.account.userId === 'u' && where.id === 'c' ? convo : null,
      ),
    },
    zaloConversationPreference: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn(
        async ({ where }) =>
          prefs.get(key(where.userId_conversationId)) ?? null,
      ),
      upsert: jest.fn(async ({ where, create, update }) => {
        const k = key(where.userId_conversationId);
        const row = {
          muted: false,
          muteUntil: null,
          pinnedAt: null,
          markedUnread: false,
          readAt: null,
          legacyUnreadCount: 0,
          ...prefs.get(k),
          ...(prefs.has(k) ? update : create),
          updatedAt: new Date(),
        };
        prefs.set(k, row);
        return row;
      }),
    },
    zaloMessage: {
      create: jest.fn(async ({ data }) => data),
      count: jest.fn().mockResolvedValue(3),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    notification: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    zaloPersonalConnection: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'a',
        externalUserId: 'self',
        status: 'CONNECTED',
        connectionId: 's',
      }),
      findMany: jest.fn().mockResolvedValue([{ id: 'a' }]),
    },
    zaloMessageReceipt: {
      create: jest.fn(async ({ data }) => {
        if (
          receipts.some(
            (row) =>
              row.accountId === data.accountId &&
              row.eventKey === data.eventKey,
          )
        )
          throw { code: 'P2002' };
        const row = { ...data, observedAt: new Date() };
        receipts.push(row);
        return row;
      }),
      findMany: jest.fn(async ({ where }) =>
        receipts.filter(
          (row) =>
            row.accountId === where.accountId &&
            row.threadId === where.threadId &&
            row.providerMessageId === where.providerMessageId,
        ),
      ),
    },
    zaloMessageSendAttempt: {
      create: jest.fn(async ({ data }) => {
        const k = `${data.userId}:${data.requestId}`;
        if (attempts.has(k)) throw { code: 'P2002' };
        const row = {
          ...data,
          providerMessageId: null,
          errorCode: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        attempts.set(k, row);
        return row;
      }),
      findUnique: jest.fn(
        async ({ where }) =>
          attempts.get(
            `${where.userId_requestId.userId}:${where.userId_requestId.requestId}`,
          ) ?? null,
      ),
      findFirst: jest.fn(
        async ({ where }) =>
          attempts.get(`${where.userId}:${where.requestId}`) ?? null,
      ),
      updateMany: jest.fn(async ({ where, data }) => {
        const row = attempts.get(`${where.userId}:${where.requestId}`);
        if (!row || !where.status.in.includes(row.status)) return { count: 0 };
        Object.assign(row, data, { updatedAt: new Date() });
        return { count: 1 };
      }),
    },
  };
  const connector = {
    setMutedConversation: jest.fn(),
    setPinnedConversation: jest.fn(),
    onReceipt: jest.fn().mockReturnValue(jest.fn()),
  };
  prisma.$transaction.mockImplementation((work) => work(prisma));
  const events = { emit: jest.fn() };
  const service = new ZaloInboxStateService(
    prisma as never,
    connector as never,
    events as never,
  );
  return {
    service,
    prisma,
    connector,
    events,
    prefs,
    attempts,
    receipts,
    convo,
  };
}

describe('C1 local preferences and durable receipts/sends (no live API)', () => {
  it.each([400, 401, 403, 407, 408, 429, 500, 502, 503, 504])(
    'stores HTTP %s truthfully and never sends again on replay',
    async (status) => {
      const h = harness(),
        work = jest.fn().mockRejectedValue(new ZaloUpstreamHttpError(status));
      const outcome = await h.service.send('u', 'a', 'peer', 'http', {}, work);
      expect(outcome).toMatchObject({
        sent: false,
        messageId: null,
        status:
          status >= 400 && status < 500 && status !== 408
            ? 'FAILED'
            : 'UNCERTAIN',
        errorCode:
          status === 429 ? 'ZALO_RATE_LIMITED' : `ZALO_UPSTREAM_HTTP_${status}`,
      });
      await h.service.send('u', 'a', 'peer', 'http', {}, work);
      expect(work).toHaveBeenCalledTimes(1);
    },
  );

  it('names the recipient who refuses messages from strangers as its own failure', async () => {
    const h = harness(),
      work = jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('nguoi nhan khong nhan tin'), { code: 123 }),
        );

    expect(
      await h.service.send('u', 'a', 'peer', 'cannot', {}, work),
    ).toMatchObject({
      sent: false,
      status: 'FAILED',
      errorCode: 'ZALO_RECIPIENT_CANNOT_MESSAGE',
    });
  });

  it('keeps any other provider rejection generic', async () => {
    const h = harness(),
      work = jest
        .fn()
        .mockRejectedValue(Object.assign(new Error('nope'), { code: 500 }));

    expect(
      await h.service.send('u', 'a', 'peer', 'other', {}, work),
    ).toMatchObject({
      status: 'FAILED',
      errorCode: 'ZALO_REJECTED',
    });
  });

  it('replays an old mentions-less hash only when the stored confirmed message proves the mentions', async () => {
    const h = harness(),
      work = jest.fn().mockResolvedValue({ messageId: 'confirmed' });
    const mentions = [{ pos: 0, uid: 'peer', len: 5 }];
    await h.service.send(
      'u',
      'a',
      'peer',
      'legacy',
      { text: '@peer', file: null },
      work,
    );
    h.prisma.zaloMessage.findFirst.mockResolvedValue({ mentions } as never);
    expect(
      await h.service.send(
        'u',
        'a',
        'peer',
        'legacy',
        { text: '@peer', mentions, file: null },
        work,
      ),
    ).toMatchObject({ status: 'SENT', messageId: 'confirmed' });
    expect(h.prisma.zaloMessage.findFirst).toHaveBeenCalledWith({
      where: {
        zaloMessageId: 'confirmed',
        isFromSelf: true,
        conversation: { accountId: 'a', threadId: 'peer' },
      },
      select: { mentions: true },
    });
    await expect(
      h.service.send(
        'u',
        'a',
        'peer',
        'legacy',
        {
          text: '@peer',
          mentions: [{ pos: 0, uid: 'different', len: 5 }],
          file: null,
        },
        work,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    h.prisma.zaloMessage.findFirst.mockResolvedValue(null);
    await expect(
      h.service.send(
        'u',
        'a',
        'peer',
        'legacy',
        { text: '@peer', mentions, file: null },
        work,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it.each(['UNCERTAIN', 'FAILED', 'SENDING'])(
    'does not reinterpret a legacy %s attempt as confirmed or resend it',
    async (status) => {
      const h = harness(),
        work = jest.fn().mockResolvedValue({ messageId: 'confirmed' });
      await h.service.send(
        'u',
        'a',
        'peer',
        'legacy',
        { text: '@peer', file: null },
        work,
      );
      Object.assign(h.attempts.get('u:legacy'), {
        status,
        providerMessageId: null,
      });
      await expect(
        h.service.send(
          'u',
          'a',
          'peer',
          'legacy',
          {
            text: '@peer',
            mentions: [{ pos: 0, uid: 'peer', len: 5 }],
            file: null,
          },
          work,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(h.prisma.zaloMessage.findFirst).not.toHaveBeenCalled();
      expect(work).toHaveBeenCalledTimes(1);
    },
  );

  it('excludes deleted, hidden and recalled messages from live unread counts', async () => {
    const h = harness();
    const messages = [
      { deletedAt: null, hiddenForSelfAt: null, undoneAt: null },
      { deletedAt: new Date(), hiddenForSelfAt: null, undoneAt: null },
      { deletedAt: null, hiddenForSelfAt: new Date(), undoneAt: null },
      { deletedAt: null, hiddenForSelfAt: null, undoneAt: new Date() },
    ];
    h.prisma.zaloMessage.count.mockImplementation(
      async ({ where }: any) =>
        messages.filter((m) =>
          Object.entries(m).every(
            ([key, value]) => where[key] === undefined || where[key] === value,
          ),
        ).length,
    );
    expect(await h.service.preferences('u', 'c')).toMatchObject({
      unreadCount: 1,
    });
  });

  it('rejects reusing a send request for different mentions without sending again', async () => {
    const h = harness();
    const send = jest.fn().mockResolvedValue({ messageId: 'confirmed' });
    await h.service.send(
      'u',
      'a',
      'peer',
      'request',
      { text: '@peer', mentions: [{ pos: 0, uid: 'peer', len: 5 }] },
      send,
    );
    await expect(
      h.service.send(
        'u',
        'a',
        'peer',
        'request',
        { text: '@peer', mentions: [{ pos: 0, uid: 'other-peer', len: 5 }] },
        send,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('publishes explicit durable delivery state and never downgrades seen on late delivery', async () => {
    const h = harness();
    h.prisma.zaloMessage.findFirst.mockResolvedValue({
      id: 'local',
      conversationId: 'c',
      isFromSelf: true,
      zaloMessageId: 'm',
      conversation: { accountId: 'a', threadId: 'peer', threadType: 'USER' },
    } as never);
    const event = {
      userId: 'u',
      connectionId: 's',
      threadId: 'peer',
      threadType: 'USER' as const,
      providerMessageId: 'm',
      recipientIds: ['peer'],
    };
    await h.service.ingestReceipt({ ...event, kind: 'SEEN' });
    await h.service.ingestReceipt({ ...event, kind: 'DELIVERED' });
    const statusEvents = h.events.emit.mock.calls.filter(
      (call) => call[1] === 'message:status',
    );
    expect(statusEvents).toHaveLength(2);
    for (const call of statusEvents)
      expect(call[2]).toMatchObject({
        statusType: 'DELIVERY',
        messageId: 'local',
        providerMessageId: 'm',
        status: 'SEEN',
        seenBy: ['peer'],
        seenAt: expect.any(String),
      });
    await h.service.ingestReceipt({ ...event, kind: 'SEEN' });
    expect(
      h.events.emit.mock.calls.filter((call) => call[1] === 'message:status'),
    ).toHaveLength(2);
  });
  it('retains provider acceptance when local message persistence fails and never resends', async () => {
    const h = harness();
    const work = jest
      .fn()
      .mockRejectedValue(new ZaloConfirmedSendPersistenceError('confirmed'));
    expect(await h.service.send('u', 'a', 'peer', 'r', {}, work)).toMatchObject(
      {
        statusType: 'SEND_ATTEMPT',
        status: 'SENT',
        sent: true,
        messageId: 'confirmed',
        errorCode: 'LOCAL_PERSISTENCE_FAILED',
        confirmationSource: 'ZALO_PROVIDER_RESPONSE',
      },
    );
    await h.service.send('u', 'a', 'peer', 'r', {}, work);
    expect(work).toHaveBeenCalledTimes(1);
  });
  it('does not reclassify a database failure publishing confirmed sends as provider rejection', async () => {
    const h = harness();
    h.prisma.zaloMessageSendAttempt.updateMany.mockRejectedValueOnce({
      code: 1064,
    });
    await expect(
      h.service.send('u', 'a', 'peer', 'r', {}, async () => ({
        messageId: 'confirmed',
      })),
    ).rejects.toEqual({ code: 1064 });
    expect(h.prisma.zaloMessageSendAttempt.updateMany).toHaveBeenCalledTimes(1);
    expect(h.attempts.get('u:r').status).toBe('SENDING');
  });
  it.each(['', ' ', 'undefined', 'null', '0'])(
    'does not treat invalid provider id %j as sent',
    async (messageId) => {
      const h = harness();
      expect(
        await h.service.send('u', 'a', 'peer', 'r', {}, async () => ({
          messageId,
        })),
      ).toMatchObject({ status: 'UNCERTAIN', sent: false, messageId: null });
    },
  );
  it('serializes local read/live insert and preserves arrivals in the same millisecond', async () => {
    jest.useFakeTimers();
    const h = harness();
    const readAt = new Date();
    h.prisma.zaloConversationPreference.findFirst.mockResolvedValue({
      readAt,
    } as never);
    const data = {
      conversationId: 'c',
      zaloMessageId: 'm',
      sentAt: new Date(),
      isFromSelf: false,
    };
    const message = await h.service.persistLiveMessage('u', data);
    expect(message.inboxReceivedAt!.getTime()).toBe(readAt.getTime() + 1);
    expect(h.prisma.$queryRaw).toHaveBeenCalled();
    h.prisma.zaloMessage.findFirst.mockResolvedValue({
      inboxReceivedAt: message.inboxReceivedAt,
    } as never);
    await h.service.patch('u', 'c', { unread: false, syncToZalo: false });
    expect(h.prefs.get('u:c').readAt.getTime()).toBe(
      message.inboxReceivedAt!.getTime(),
    );
    h.prisma.$queryRaw.mockResolvedValue([]);
    await expect(
      h.service.persistLiveMessage('other', data),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  afterEach(() => jest.useRealTimers());
  it('mutes forever or until expiry, unmutes, suppresses notifications even offline', async () => {
    jest.useFakeTimers();
    const h = harness();
    h.convo.account.status = 'DISCONNECTED';
    expect(
      await h.service.patch('u', 'c', { muted: true, syncToZalo: false }),
    ).toMatchObject({ muted: true, notificationsEnabled: false });
    expect(await h.service.shouldNotify('u', 'c')).toBe(false);
    await h.service.patch('u', 'c', {
      muted: true,
      durationSeconds: 60,
      syncToZalo: false,
    });
    await jest.advanceTimersByTimeAsync(60001);
    expect(await h.service.shouldNotify('u', 'c')).toBe(true);
    expect(
      await h.service.patch('u', 'c', { muted: false, syncToZalo: false }),
    ).toMatchObject({ muteUntil: null });
    expect(h.connector.setMutedConversation).not.toHaveBeenCalled();
    expect(h.events.emit).toHaveBeenCalledWith(
      'u',
      'conversation:update',
      expect.objectContaining({
        sourceAccountId: 'a',
        settings: expect.any(Object),
      }),
    );
  });
  it('pins idempotently and includes manual unread markers in the displayed count', async () => {
    const h = harness();
    const first = await h.service.patch('u', 'c', {
      pinned: true,
      syncToZalo: false,
    });
    expect(
      (await h.service.patch('u', 'c', { pinned: true, syncToZalo: false }))
        .pinnedAt,
    ).toEqual(first.pinnedAt);
    await h.service.patch('u', 'c', { pinned: false, syncToZalo: false });
    h.prisma.zaloMessage.count.mockResolvedValue(0);
    expect(
      await h.service.patch('u', 'c', { unread: true, syncToZalo: false }),
    ).toMatchObject({ unread: true, unreadCount: 1 });
    await h.service.patch('u', 'c', { unread: false, syncToZalo: false });
    expect(h.prefs.get('u:c')).toMatchObject({
      markedUnread: false,
      legacyUnreadCount: 0,
      readAt: expect.any(Date),
    });
    expect(h.prisma.zaloMessage.count).toHaveBeenLastCalledWith({
      where: expect.objectContaining({
        inboxReceivedAt: { gt: expect.any(Date) },
        isFromSelf: false,
        undoneAt: null,
        hiddenForSelfAt: null,
      }),
    });
    expect(h.prisma.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u',
          type: 'INBOX_MESSAGE',
          dedupeKey: 'c',
          readAt: null,
        },
      }),
    );
  });
  it('persists and clears priority in the same transaction as the owner read watermark', async () => {
    const h = harness();
    await h.service.patch('u', 'c', { unread: true, syncToZalo: false });
    expect(h.prisma.$executeRaw).toHaveBeenLastCalledWith(
      expect.objectContaining({ values: [expect.any(Date), 'c'] }),
    );
    expect(h.prefs.get('u:c').markedUnread).toBe(true);
    await h.service.patch('u', 'c', { unread: false, syncToZalo: false });
    expect(h.prisma.$executeRaw).toHaveBeenLastCalledWith(
      expect.objectContaining({ values: [null, 'c'] }),
    );
    expect(h.prefs.get('u:c').markedUnread).toBe(false);
  });
  it('preserves baseline unread, isolates staff and rejects foreign accounts', async () => {
    const h = harness();
    h.prefs.set('u:c', {
      legacyUnreadCount: 4,
      muted: false,
      updatedAt: new Date(),
    });
    expect(await h.service.preferences('u', 'c')).toMatchObject({
      unreadCount: 7,
    });
    await expect(h.service.preferences('other', 'c')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      h.service.patch('u', 'foreign', { muted: true, syncToZalo: false }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.prisma.zaloConversation.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'foreign', account: { userId: 'u' } },
      }),
    );
  });
  it('syncs only explicit native mute/pin, rejects native read and offline changes before local write', async () => {
    const h = harness();
    await h.service.patch('u', 'c', {
      muted: true,
      durationSeconds: 60,
      syncToZalo: true,
    });
    expect(h.connector.setMutedConversation).toHaveBeenCalledWith(
      { connectionId: 's', threadId: 'peer', threadType: 'USER' },
      true,
      60,
    );
    await expect(
      h.service.patch('u', 'c', { unread: false, syncToZalo: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    h.convo.account.status = 'DISCONNECTED';
    await expect(
      h.service.patch('u', 'c', { pinned: true, syncToZalo: true }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(h.prefs.get('u:c').pinnedAt).toBeNull();
  });
  it('deduplicates receipts before message arrival and merges out of order without downgrade', async () => {
    const h = harness();
    const base = {
      userId: 'u',
      connectionId: 's',
      threadId: 'peer',
      threadType: 'USER' as const,
      providerMessageId: 'm',
      recipientIds: ['self', 'peer', 'peer'],
    };
    await h.service.ingestReceipt({ ...base, kind: 'SEEN' });
    await h.service.ingestReceipt({ ...base, kind: 'SEEN' });
    await h.service.ingestReceipt({ ...base, kind: 'DELIVERED' });
    expect(h.receipts).toHaveLength(2);
    expect(h.events.emit).not.toHaveBeenCalled();
    h.prisma.zaloMessage.findFirst.mockResolvedValue({
      id: 'local',
      isFromSelf: true,
      zaloMessageId: 'm',
      conversation: { accountId: 'a', threadId: 'peer', threadType: 'USER' },
    } as never);
    expect(await h.service.messageState('u', 'local')).toMatchObject({
      status: 'SEEN',
      seenBy: ['peer'],
      deliveredTo: ['peer'],
      customerReadConfirmed: true,
    });
    const restarted = new ZaloInboxStateService(
      h.prisma as never,
      h.connector as never,
      h.events as never,
    );
    expect(await restarted.messageState('u', 'local')).toMatchObject({
      status: 'SEEN',
    });
    h.prisma.zaloPersonalConnection.findFirst.mockResolvedValue(null);
    await h.service.ingestReceipt({
      ...base,
      kind: 'SEEN',
      providerMessageId: 'foreign',
    });
    expect(h.receipts).toHaveLength(2);
  });
  it('never treats incoming messages or partial group receipts as customer all-read', () => {
    const rows = [
      { kind: 'SEEN', recipientId: 'peer', observedAt: new Date() },
    ];
    expect(projectReceipts('m', true, 'GROUP', rows)).toMatchObject({
      status: 'SEEN',
      allMembersSeen: null,
      groupReadScope: 'OBSERVED_MEMBERS_ONLY',
    });
    expect(projectReceipts('m', false, 'USER', [])).toMatchObject({
      status: 'RECEIVED',
      customerReadConfirmed: false,
    });
    expect(projectReceipts('m', true, 'USER', [])).toMatchObject({
      status: 'SENT',
      customerReadConfirmed: false,
    });
  });

  it('decorates colliding provider IDs separately for each source account in one batch', async () => {
    const h = harness();
    const messages = ['a', 'b'].map((accountId) => ({
      id: `local-${accountId}`,
      isFromSelf: true,
      zaloMessageId: 'same-provider-id',
      conversation: { accountId, threadId: 'peer', threadType: 'USER' },
    }));
    (h.prisma.zaloMessage as any).findMany = jest
      .fn()
      .mockResolvedValue(messages);
    h.prisma.zaloMessageReceipt.findMany.mockImplementation(async () => [
      {
        accountId: 'a',
        threadId: 'peer',
        threadType: 'USER',
        providerMessageId: 'same-provider-id',
        recipientId: 'peer',
        kind: 'SEEN',
        observedAt: new Date(),
      },
    ]);
    const rows = await h.service.decorateMessages('u', [
      { messageId: 'local-a' },
      { messageId: 'local-b' },
    ]);
    expect(rows[0].delivery.status).toBe('SEEN');
    expect(rows[1].delivery.status).toBe('SENT');
    expect((h.prisma.zaloMessage as any).findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ['local-a', 'local-b'] },
          conversation: { account: { userId: 'u' } },
        },
      }),
    );
    expect(h.prisma.zaloMessageReceipt.findMany).toHaveBeenCalledTimes(1);
  });

  it('chunks large outgoing message batches in decorateMessages to avoid MariaDB placeholder limits', async () => {
    const h = harness();
    const total = 1_100;
    const allMessages = Array.from({ length: total }, (_, idx) => ({
      id: `m-${idx}`,
      isFromSelf: true,
      zaloMessageId: `p-${idx}`,
      conversation: {
        accountId: 'a',
        threadId: `peer-${idx}`,
        threadType: 'USER',
      },
    }));
    (h.prisma.zaloMessage as any).findMany = jest.fn(async ({ where }) =>
      allMessages.filter((m) => where.id.in.includes(m.id)),
    );
    (h.prisma.zaloMessageReceipt as any).findMany = jest.fn(
      async ({ where }) => {
        expect(where.OR.length).toBeLessThanOrEqual(500);
        return [];
      },
    );

    const rows = await h.service.decorateMessages(
      'u',
      allMessages.map((m) => ({ messageId: m.id })),
    );

    expect(rows).toHaveLength(total);
    expect((h.prisma.zaloMessage as any).findMany).toHaveBeenCalledTimes(2);
    expect(h.prisma.zaloMessageReceipt.findMany).toHaveBeenCalledTimes(3);
  });

  it('counts and scopes employee preferences in batches rather than sharing state', async () => {
    const h = harness();
    (h.prisma.zaloConversation as any).findMany = jest
      .fn()
      .mockResolvedValue([{ id: 'c', accountId: 'a' }]);
    (h.prisma.zaloConversationPreference as any).findMany = jest
      .fn()
      .mockResolvedValue([
        {
          conversationId: 'c',
          muted: true,
          muteUntil: null,
          legacyUnreadCount: 2,
          readAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
    (h.prisma.$queryRaw as jest.Mock).mockResolvedValueOnce([
      { conversationId: 'c', cnt: 3 },
    ]);
    const rows = await h.service.decorateConversations('u', [
      { conversationId: 'c', messages: [] },
    ]);
    expect(rows[0]).toMatchObject({
      muted: true,
      notificationsEnabled: false,
      unreadCount: 5,
      sourceAccountId: 'a',
    });
    expect(
      (h.prisma.zaloConversationPreference as any).findMany,
    ).toHaveBeenCalledWith({
      where: { userId: 'u', conversationId: { in: ['c'] } },
    });
    (h.prisma.zaloConversation as any).findMany.mockResolvedValue([]);
    await expect(
      h.service.decorateConversations('another', [{ conversationId: 'c' }]),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('includes manually unread threads without new messages in decorated lists and preserves their priority', async () => {
    const h = harness();
    const markedUnreadAt = new Date('2026-11-16T02:00:00Z');
    (h.prisma.zaloConversation as any).findMany = jest
      .fn()
      .mockResolvedValue([{ id: 'c', accountId: 'a', markedUnreadAt }]);
    (h.prisma.zaloConversationPreference as any).findMany = jest
      .fn()
      .mockResolvedValue([{ conversationId: 'c', markedUnread: true }]);
    (h.prisma.zaloMessage as any).groupBy = jest.fn().mockResolvedValue([]);
    const rows = await h.service.decorateConversations('u', [
      { conversationId: 'c' },
    ]);
    expect(rows[0]).toMatchObject({
      unread: true,
      unreadCount: 1,
      markedUnreadAt: markedUnreadAt.toISOString(),
    });
  });
  it('persists sending/sent states, replays identical requests and rejects payload conflicts', async () => {
    const h = harness();
    const work = jest.fn().mockResolvedValue({ messageId: 'm' });
    const result = await h.service.send(
      'u',
      'a',
      'peer',
      'r',
      { text: 'text' },
      work,
    );
    expect(result).toMatchObject({
      status: 'SENT',
      sent: true,
      messageId: 'm',
    });
    expect(
      await h.service.send('u', 'a', 'peer', 'r', { text: 'text' }, work),
    ).toEqual(result);
    await expect(
      h.service.send('u', 'a', 'peer', 'r', { text: 'changed' }, work),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(work).toHaveBeenCalledTimes(1);
    expect(h.events.emit).toHaveBeenCalledWith(
      'u',
      'message:status',
      expect.objectContaining({ status: 'SENDING' }),
    );
  });
  it('prevents simultaneous duplicate sends and represents a known offline failure', async () => {
    const h = harness();
    const work = jest.fn().mockResolvedValue({ messageId: 'm' });
    await Promise.all([
      h.service.send('u', 'a', 'peer', 'r', {}, work),
      h.service.send('u', 'a', 'peer', 'r', {}, work),
    ]);
    expect(work).toHaveBeenCalledTimes(1);
    h.prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
      id: 'a',
      status: 'DISCONNECTED',
      connectionId: null,
    } as never);
    expect(
      await h.service.send('u', 'a', 'peer', 'offline', {}, work),
    ).toMatchObject({
      status: 'FAILED',
      errorCode: 'ZALO_ACCOUNT_OFFLINE',
      sent: false,
    });
    expect(work).toHaveBeenCalledTimes(1);
  });
  it.each([
    [{ code: 166 }, 'FAILED'],
    [new Error('private upstream'), 'UNCERTAIN'],
    [{}, 'UNCERTAIN'],
  ])(
    'distinguishes explicit rejection and uncertain delivery',
    async (error, status) => {
      const h = harness();
      expect(
        await h.service.send('u', 'a', 'peer', 'r', {}, () =>
          Promise.reject(error),
        ),
      ).toMatchObject({ status, sent: false });
    },
  );
  it('holds uncertain state after timeout/restart, never retries, accepts late confirmation', async () => {
    jest.useFakeTimers();
    const h = harness();
    let resolve!: (value: { messageId: string }) => void;
    const work = jest.fn(
      () =>
        new Promise<{ messageId: string }>((r) => {
          resolve = r;
        }),
    );
    const task = h.service.send('u', 'a', 'peer', 'r', {}, work);
    await jest.advanceTimersByTimeAsync(20001);
    expect(await task).toMatchObject({ status: 'UNCERTAIN', sent: false });
    expect(await h.service.send('u', 'a', 'peer', 'r', {}, work)).toMatchObject(
      { status: 'UNCERTAIN' },
    );
    expect(work).toHaveBeenCalledTimes(1);
    resolve({ messageId: 'late' });
    await jest.advanceTimersByTimeAsync(0);
    expect(await h.service.sendStatus('u', 'r')).toMatchObject({
      status: 'SENT',
      messageId: 'late',
    });
    h.attempts.set('u:stale', {
      ...h.attempts.get('u:r'),
      requestId: 'stale',
      status: 'SENDING',
      createdAt: new Date(Date.now() - 30000),
    });
    expect(await h.service.sendStatus('u', 'stale')).toMatchObject({
      status: 'UNCERTAIN',
    });
  });
  it('recovers pending sends as uncertain, uses one listener subscription and disposes it', async () => {
    const h = harness();
    await h.service.onModuleInit();
    expect(h.prisma.zaloMessageSendAttempt.updateMany).toHaveBeenCalledWith({
      where: { status: 'SENDING' },
      data: { status: 'UNCERTAIN', errorCode: 'PROCESS_RESTARTED' },
    });
    h.service.onModuleDestroy();
    expect(h.connector.onReceipt).toHaveBeenCalledTimes(1);
    expect(h.connector.onReceipt.mock.results[0].value).toHaveBeenCalledTimes(
      1,
    );
  });

  it('retries transient receipt persistence only, without polling Zalo', async () => {
    jest.useFakeTimers();
    const h = harness();
    const ingest = jest
      .spyOn(h.service, 'ingestReceipt')
      .mockRejectedValueOnce(new Error('db temporarily unavailable'))
      .mockResolvedValue(undefined);
    await h.service.onModuleInit();
    h.connector.onReceipt.mock.calls[0][0]({
      userId: 'u',
      connectionId: 's',
      threadId: 'peer',
      threadType: 'USER',
      providerMessageId: 'm',
      recipientIds: ['peer'],
      kind: 'SEEN',
    });
    await jest.advanceTimersByTimeAsync(251);
    expect(ingest).toHaveBeenCalledTimes(2);
    h.service.onModuleDestroy();
  });
  it('validates opt-in native requestId, boolean and duration bounds', async () => {
    expect(
      await validate(
        plainToInstance(ZaloConversationPreferencesDto, {
          muted: true,
          durationSeconds: 60,
        }),
      ),
    ).toHaveLength(0);
    expect(
      (
        await validate(
          plainToInstance(ZaloConversationPreferencesDto, {
            muted: 'true',
            durationSeconds: 0,
            syncToZalo: true,
          }),
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(isMuted({ muted: true, muteUntil: new Date(0) })).toBe(false);
  });
});
