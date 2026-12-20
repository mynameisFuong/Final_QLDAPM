import { NotImplementedException } from '@nestjs/common';
import {
  UnconfiguredZaloPersonalConnector,
  ZaloPersonalConnector,
} from './zalo-personal.connector';
import { ZaloPersonalService } from './zalo-personal.service';

const CONNECTION_ID = '11111111-1111-4111-8111-111111111111';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'account-1',
    userId: 'user-a',
    status: 'DISCONNECTED',
    connectionId: null,
    challengeExpiresAt: null,
    encryptedCredential: null,
    displayName: null,
    avatarUrl: null,
    externalUserId: null,
    connectedAt: null,
    lastSeenAt: null,
    ...overrides,
  };
}

describe('ZaloPersonalService', () => {
  const connectionStore = {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
    updateMany: jest.fn(),
  };
  const conversationStore = {
    updateMany: jest.fn(),
    findFirst: jest.fn().mockResolvedValue(null),
  };
  const tagStore = { updateMany: jest.fn() };
  const friendStore = {
    findFirst: jest.fn(),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const prisma = {
    zaloPersonalConnection: connectionStore,
    zaloConversation: conversationStore,
    zaloTag: tagStore,
    zaloFriend: friendStore,
    zaloFriendSync: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    $transaction: jest.fn((operations: Promise<unknown>[]) =>
      Promise.all(operations),
    ),
  };
  const encryption = {
    encrypt: jest.fn((value: string) => `encrypted:${value}`),
    decrypt: jest.fn((value: string) => value.replace('encrypted:', '')),
  };
  const config = { get: jest.fn(() => 5) };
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
    addGroupMembers: jest.fn(),
    fetchGroupMembers: jest.fn(),
    getFriendRequestStatus: jest.fn(),
    sendFriendRequest: jest.fn(),
  };
  const service = new ZaloPersonalService(
    prisma as never,
    encryption as never,
    config as never,
    connector,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockReturnValue(5);
    connectionStore.findMany.mockResolvedValue([]);
    connectionStore.findUnique.mockResolvedValue(null);
    connectionStore.delete.mockResolvedValue({ id: 'deleted' });
    connectionStore.updateMany.mockResolvedValue({ count: 1 });
    conversationStore.updateMany.mockResolvedValue({ count: 0 });
    tagStore.updateMany.mockResolvedValue({ count: 0 });
    connectionStore.deleteMany.mockResolvedValue({ count: 1 });
    connectionStore.create.mockResolvedValue({ id: 'account-1' });
    friendStore.findFirst.mockResolvedValue(null);
  });

  it('returns the disconnected contract when the user has no nick', async () => {
    await expect(service.getConnectionStatus('user-a')).resolves.toEqual({
      connected: false,
      usable: false,
      status: 'disconnected',
    });
    expect(connectionStore.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-a', status: { not: 'DISCONNECTED' } },
      }),
    );
  });

  it('returns only connected public fields and never the credential', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({
        status: 'CONNECTED',
        connectionId: CONNECTION_ID,
        displayName: 'Zalo User',
        avatarUrl: 'https://example.com/avatar.jpg',
        externalUserId: 'zalo-123',
      }),
    ]);

    const result = await service.getConnectionStatus('user-a');

    expect(result).toEqual({
      connected: true,
      usable: true,
      status: 'connected',
      displayName: 'Zalo User',
      avatarUrl: 'https://example.com/avatar.jpg',
      externalUserId: 'zalo-123',
    });
    expect(JSON.stringify(result)).not.toMatch(/credential|cookie|imei/i);
  });

  it.each([
    ['CONNECTING', 'connecting'],
    ['WAITING_FOR_QR_SCAN', 'waiting_for_qr_scan'],
    ['ERROR', 'error'],
    ['DISCONNECTED', 'disconnected'],
  ])(
    'maps persisted %s state to the public status %s',
    async (state, status) => {
      connectionStore.findMany.mockResolvedValue([
        row({
          status: state,
          connectionId: CONNECTION_ID,
          challengeExpiresAt:
            state === 'WAITING_FOR_QR_SCAN'
              ? new Date(Date.now() + 60_000)
              : null,
        }),
      ]);

      await expect(service.getConnectionStatus('user-a')).resolves.toEqual({
        connected: false,
        usable: false,
        status,
      });
    },
  );

  it('lists every linked nick alongside the per-user limit', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({ id: 'account-1', status: 'DISCONNECTED' }),
      row({ id: 'account-2', status: 'DISCONNECTED' }),
    ]);

    const result = await service.listAccounts('user-a');

    expect(result.limit).toBe(5);
    expect(result.accounts.map((account) => account.accountId)).toEqual([
      'account-1',
      'account-2',
    ]);
    expect(JSON.stringify(result)).not.toMatch(/credential|cookie|imei/i);
  });

  it('keeps healthy nicks visible when one status check fails, without disconnecting it', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({
        id: 'broken-status',
        status: 'CONNECTED',
        connectionId: 'slow',
        encryptedCredential: 'encrypted:credential',
      }),
      row({
        id: 'healthy-status',
        status: 'CONNECTED',
        connectionId: 'healthy',
        encryptedCredential: 'encrypted:credential',
      }),
    ]);
    connector.getConnectionStatus.mockImplementation(
      async ({ connectionId }) => {
        if (connectionId === 'slow')
          throw new Error('provider temporarily unavailable');
        return { state: 'CONNECTED', connected: true };
      },
    );
    const result = await service.listAccounts('user-a');
    expect(result.accounts).toEqual([
      expect.objectContaining({
        accountId: 'broken-status',
        connected: false,
        usable: false,
        statusCheckError: 'UNAVAILABLE',
      }),
      expect.objectContaining({ accountId: 'healthy-status', connected: true }),
    ]);
    expect(connectionStore.updateMany).not.toHaveBeenCalled();
    expect(connector.disconnect).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toMatch(/credential|cookie|imei/i);
  });

  it('bounds slow status checks and shares pending recovery across repeated list requests', async () => {
    jest.useFakeTimers();
    let complete!: (value: { state: 'CONNECTED'; connected: true }) => void;
    const recovery = new Promise<{ state: 'CONNECTED'; connected: true }>(
      (resolve) => {
        complete = resolve;
      },
    );
    try {
      connectionStore.findMany.mockResolvedValue([
        row({
          id: 'slow-status',
          status: 'CONNECTED',
          connectionId: 'slow-status-session',
          encryptedCredential: 'encrypted:credential',
        }),
      ]);
      connector.getConnectionStatus.mockReturnValue(recovery);
      const first = service.listAccounts('user-a');
      const second = service.listAccounts('user-a');
      await jest.advanceTimersByTimeAsync(5000);
      for (const result of await Promise.all([first, second])) {
        expect(result.accounts[0]).toMatchObject({
          accountId: 'slow-status',
          connected: false,
          usable: false,
          statusCheckError: 'TIMEOUT',
        });
      }
      expect(connector.getConnectionStatus).toHaveBeenCalledTimes(1);
      const third = service.listAccounts('user-a');
      complete({ state: 'CONNECTED', connected: true });
      expect((await third).accounts[0]).toMatchObject({ connected: true });
      expect(connector.getConnectionStatus).toHaveBeenCalledTimes(1);
      expect(connectionStore.updateMany).not.toHaveBeenCalled();
    } finally {
      complete({ state: 'CONNECTED', connected: true });
      jest.useRealTimers();
    }
  });

  it('bounds stalled reconcile calls when listAccounts is called with nonBlocking', async () => {
    jest.useFakeTimers();
    try {
      connectionStore.findMany.mockResolvedValue([
        row({
          id: 'account-slow',
          status: 'RECONNECTING',
          connectionId: CONNECTION_ID,
          encryptedCredential: 'encrypted-value',
        }),
      ]);
      connector.getConnectionStatus.mockReturnValue(new Promise(() => {}));

      const promise = service.listAccounts('user-a', { nonBlocking: true });
      await jest.advanceTimersByTimeAsync(2_100);
      const result = await promise;

      expect(result.accounts).toHaveLength(1);
      expect(result.accounts[0]).toMatchObject({
        accountId: 'account-slow',
        status: 'reconnecting',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  describe('live contact lookup', () => {
    const accountId = '11111111-1111-4111-8111-111111111111';

    beforeEach(() => {
      connectionStore.findFirst.mockResolvedValue({
        connectionId: CONNECTION_ID,
        externalUserId: '999999999',
        status: 'CONNECTED',
      });
    });

    it('normalizes the phone and returns the direct zca-js result', async () => {
      connector.findContactByPhone.mockResolvedValue({
        userId: '123456789',
        displayName: 'Zalo User',
        avatarUrl: 'https://example.com/avatar.jpg',
        friendshipStatus: 'NONE',
      });

      await expect(
        service.searchContactByPhone('user-a', accountId, '+84 867 184 252'),
      ).resolves.toEqual({
        userId: '123456789',
        displayName: 'Zalo User',
        avatar: 'https://example.com/avatar.jpg',
        phone: '+84867184252',
        friendshipStatus: 'NONE',
      });
      expect(connectionStore.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: accountId, userId: 'user-a' } }),
      );
      expect(connector.findContactByPhone).toHaveBeenCalledWith(
        CONNECTION_ID,
        '0867184252',
      );
      expect(connector.sendFriendRequest).not.toHaveBeenCalled();
    });

    it('returns a real not-found error without fabricating a result', async () => {
      connector.findContactByPhone.mockResolvedValue(null);

      await expect(
        service.searchContactByPhone('user-a', accountId, '0867184252'),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('rejects an invalid phone before touching the account or Zalo', async () => {
      await expect(
        service.searchContactByPhone('user-a', accountId, '1234'),
      ).rejects.toMatchObject({ status: 400 });
      expect(connectionStore.findFirst).not.toHaveBeenCalled();
      expect(connector.findContactByPhone).not.toHaveBeenCalled();
    });

    it('rejects an account owned by another user', async () => {
      connectionStore.findFirst.mockResolvedValue(null);

      await expect(
        service.searchContactByPhone('user-a', accountId, '0867184252'),
      ).rejects.toMatchObject({ status: 404 });
      expect(connector.findContactByPhone).not.toHaveBeenCalled();
    });

    it('returns 503 when the selected account is offline', async () => {
      connectionStore.findFirst.mockResolvedValue({
        connectionId: CONNECTION_ID,
        externalUserId: '999999999',
        status: 'ERROR',
      });

      await expect(
        service.searchContactByPhone('user-a', accountId, '0867184252'),
      ).rejects.toMatchObject({ status: 503 });
      expect(connector.findContactByPhone).not.toHaveBeenCalled();
    });

    // RECONNECTING resolves on its own, so it must not fail the lookup: the
    // call goes through and the connection manager waits the relogin out.
    // See `zalo-connection-status.ts`.
    it('still looks a contact up while the nick is reconnecting', async () => {
      connectionStore.findFirst.mockResolvedValue({
        connectionId: CONNECTION_ID,
        externalUserId: '999999999',
        status: 'RECONNECTING',
      });
      friendStore.findFirst.mockResolvedValue(null);
      connector.findContactByPhone.mockResolvedValue({
        userId: '123456789',
        displayName: 'Khách A',
        avatarUrl: null,
        friendshipStatus: 'NONE',
      });

      await expect(
        service.searchContactByPhone('user-a', accountId, '0867184252'),
      ).resolves.toMatchObject({ userId: '123456789' });
      expect(connector.findContactByPhone).toHaveBeenCalled();
    });

    it('returns the synced database profile without calling Zalo', async () => {
      friendStore.findFirst.mockResolvedValue({
        zaloUserId: '123456789',
        name: 'Tên đã đồng bộ',
        avatar: 'https://example.com/stored.jpg',
        profile: {
          zaloName: 'Tên Zalo',
          cover: 'https://example.com/cover.jpg',
          phoneNumber: null,
          gender: null,
          dateOfBirth: null,
          dateOfBirthText: null,
          status: null,
          isFriend: true,
        },
      });

      await expect(
        service.getContactProfile('user-a', accountId, '123456789'),
      ).resolves.toMatchObject({
        userId: '123456789',
        displayName: 'Tên đã đồng bộ',
        phone: null,
        gender: null,
        isFriend: true,
        friendshipStatus: 'FRIEND',
        source: 'DATABASE',
      });
      expect(connectionStore.findFirst).not.toHaveBeenCalled();
      expect(connector.fetchConversationProfile).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent live profile requests and caches the result', async () => {
      connector.fetchConversationProfile.mockResolvedValue({
        threadType: 'USER',
        userId: '123456789',
        displayName: 'Live profile',
        zaloName: null,
        alias: null,
        avatarUrl: null,
        coverUrl: null,
        backgroundAvatarUrl: null,
        gender: null,
        dateOfBirth: null,
        dateOfBirthText: null,
        phoneNumber: null,
        status: null,
        globalId: null,
        isFriend: null,
        isBlocked: null,
        friendRequest: null,
        group: null,
      });

      const first = service.getContactProfile('user-a', accountId, '123456789');
      const second = service.getContactProfile(
        'user-a',
        accountId,
        '123456789',
      );
      await expect(Promise.all([first, second])).resolves.toHaveLength(2);
      await expect(
        service.getContactProfile('user-a', accountId, '123456789'),
      ).resolves.toMatchObject({ source: 'ZALO' });
      expect(connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
      connectionStore.findFirst.mockResolvedValue({ status: 'DISCONNECTED' });
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 6 * 60_000);
      await expect(
        service.getContactProfile('user-a', accountId, '123456789'),
      ).resolves.toMatchObject({
        dataStatus: 'STALE_CACHE',
        sourceAccountId: accountId,
      });
      clock.mockRestore();
      connectionStore.findFirst.mockResolvedValue(null);
      await expect(
        service.getContactProfile('user-a', accountId, '123456789'),
      ).rejects.toMatchObject({ status: 404 });
      expect(connector.fetchConversationProfile).toHaveBeenCalledTimes(1);
    });

    it('uses bounded backoff and returns a sanitized 429 for upstream limits', async () => {
      jest.useFakeTimers();
      connector.fetchConversationProfile.mockRejectedValue(
        new Error('Request failed with status code 429; private upstream data'),
      );

      const request = service.getContactProfile(
        'user-a',
        accountId,
        '987654321',
      );
      const rejection = expect(request).rejects.toMatchObject({
        status: 429,
        response: {
          error: 'ZALO_PROFILE_RATE_LIMITED',
          message: 'Zalo đang giới hạn truy cập hồ sơ. Vui lòng thử lại sau.',
        },
      });
      await jest.runAllTimersAsync();
      await rejection;
      expect(connector.fetchConversationProfile).toHaveBeenCalledTimes(3);
      jest.useRealTimers();
    });

    it('reports a non-public profile without inventing missing fields', async () => {
      connector.fetchConversationProfile.mockResolvedValue(null);

      await expect(
        service.getContactProfile('user-a', accountId, '555555555'),
      ).rejects.toMatchObject({
        status: 404,
        response: { error: 'ZALO_PROFILE_UNAVAILABLE' },
      });
    });

    it('bounds a slow live profile request with a sanitized timeout', async () => {
      jest.useFakeTimers();
      let resolveProfile!: (value: null) => void;
      connector.fetchConversationProfile.mockReturnValue(
        new Promise((resolve) => {
          resolveProfile = resolve;
        }),
      );

      const request = service.getContactProfile(
        'user-a',
        accountId,
        '666666666',
      );
      const rejection = expect(request).rejects.toMatchObject({
        status: 504,
        response: { error: 'ZALO_PROFILE_TIMEOUT' },
      });
      await jest.advanceTimersByTimeAsync(8_001);
      await rejection;
      resolveProfile(null);
      await jest.runAllTimersAsync();
      jest.useRealTimers();
    });

    it('preserves a sanitized upstream rejection', async () => {
      connector.findContactByPhone.mockRejectedValue(
        Object.assign(new Error('upstream rejected private phone'), {
          status: 502,
        }),
      );

      await expect(
        service.searchContactByPhone('user-a', accountId, '0867184252'),
      ).rejects.toMatchObject({ status: 502 });
    });

    it('sends a friend request only when that action is explicitly called', async () => {
      connector.sendFriendRequest.mockResolvedValue('sent');

      await expect(
        service.sendFriendRequest(
          'user-a',
          accountId,
          '123456789',
          ' Xin chào ',
        ),
      ).resolves.toEqual({ sent: true, userId: '123456789' });
      expect(connector.sendFriendRequest).toHaveBeenCalledWith(
        CONNECTION_ID,
        '123456789',
        'Xin chào',
      );
    });
  });

  it('persists the lifecycle against the new nick row and encrypts the envelope', async () => {
    const envelope = JSON.stringify({
      version: 1,
      provider: 'zca-js',
      data: { cookie: [{ key: 'secret' }], imei: 'imei', userAgent: 'ua' },
    });
    connector.startConnection.mockImplementationOnce(async (context) => {
      await context.lifecycle?.onStateChange({
        connectionId: CONNECTION_ID,
        state: 'CONNECTING',
      });
      await context.lifecycle?.onConnected({
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
        displayName: 'Zalo User',
        avatarUrl: null,
        connectionMethod: 'zca-js-qr',
        credential: envelope,
        connectedAt: new Date('2026-10-02T12:00:00.000Z'),
        lastSeenAt: new Date('2026-10-02T12:00:00.000Z'),
      });
      return {
        connectionId: CONNECTION_ID,
        status: 'waiting_for_qr_scan',
        qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
        expiresAt: '2026-10-02T12:01:40.000Z',
      };
    });

    const challenge = await service.connect('user-a');

    expect(challenge.accountId).toBe('account-1');
    expect(encryption.encrypt).toHaveBeenCalledWith(envelope);
    expect(connectionStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'account-1', connectionId: CONNECTION_ID },
        data: expect.objectContaining({
          status: 'CONNECTED',
          encryptedCredential: `encrypted:${envelope}`,
          externalUserId: 'zalo-123',
        }),
      }),
    );
  });

  it('refreshes the session immediately when the lifecycle reports the connection closed, with no cron involved', async () => {
    const envelope = JSON.stringify({
      version: 1,
      provider: 'zca-js',
      data: { cookie: [{ key: 'secret' }], imei: 'imei', userAgent: 'ua' },
    });
    let lifecycle!: NonNullable<
      Parameters<(typeof connector)['startConnection']>[0]['lifecycle']
    >;
    connector.startConnection.mockImplementationOnce(async (context) => {
      lifecycle = context.lifecycle!;
      await lifecycle.onConnected({
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
        displayName: 'Zalo User',
        avatarUrl: null,
        connectionMethod: 'zca-js-qr',
        credential: envelope,
        connectedAt: new Date('2026-10-02T12:00:00.000Z'),
        lastSeenAt: new Date('2026-10-02T12:00:00.000Z'),
      });
      return {
        connectionId: CONNECTION_ID,
        status: 'waiting_for_qr_scan',
        qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
        expiresAt: '2026-10-02T12:01:40.000Z',
      };
    });
    await service.connect('user-a');

    // The row now has the encrypted credential from `onConnected` above —
    // reflect that for the immediate re-fetch `handleConnectionClosed` does.
    connectionStore.findFirst.mockResolvedValue(
      row({
        id: 'account-1',
        status: 'ERROR',
        connectionId: CONNECTION_ID,
        encryptedCredential: `encrypted:${envelope}`,
      }),
    );
    connector.getConnectionStatus.mockResolvedValue({
      connected: true,
      state: 'CONNECTED',
      externalUserId: 'zalo-123',
    });

    await lifecycle.onConnectionClosed?.(CONNECTION_ID);

    expect(connector.getConnectionStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-a',
        connectionId: CONNECTION_ID,
        credential: envelope,
      }),
    );
  });

  it('reattaches history onto the reconnecting row instead of leaving it on the old, disconnected one', async () => {
    const envelope = JSON.stringify({
      version: 1,
      provider: 'zca-js',
      data: { cookie: [{ key: 'secret' }], imei: 'imei', userAgent: 'ua' },
    });
    // The same real nick was soft-disconnected earlier: its row still holds
    // externalUserId 'zalo-123' (see disconnectAccount), while `connect`
    // just created a fresh row ('account-1') for this new QR attempt.
    connectionStore.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'account-old', userId: 'user-a' })
      .mockResolvedValueOnce({ userId: 'user-a' });

    connector.startConnection.mockImplementationOnce(async (context) => {
      await context.lifecycle?.onConnected({
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
        displayName: 'Zalo User',
        avatarUrl: null,
        connectionMethod: 'zca-js-qr',
        credential: envelope,
        connectedAt: new Date('2026-10-02T12:00:00.000Z'),
        lastSeenAt: new Date('2026-10-02T12:00:00.000Z'),
      });
      return {
        connectionId: CONNECTION_ID,
        status: 'waiting_for_qr_scan',
        qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
        expiresAt: '2026-10-02T12:01:40.000Z',
      };
    });

    const challenge = await service.connect('user-a');

    expect(challenge.accountId).toBe('account-1');
    expect(connectionStore.findUnique).toHaveBeenCalledWith({
      where: { externalUserId: 'zalo-123' },
      select: { id: true, userId: true },
    });
    expect(conversationStore.updateMany).toHaveBeenCalledWith({
      where: { accountId: 'account-old' },
      data: { accountId: 'account-1' },
    });
    expect(prisma.zaloFriend.updateMany).toHaveBeenCalledWith({
      where: { accountId: 'account-old' },
      data: { accountId: 'account-1' },
    });
    expect(prisma.zaloFriendSync.updateMany).toHaveBeenCalledWith({
      where: { accountId: 'account-old' },
      data: { accountId: 'account-1' },
    });
    expect(connectionStore.delete).toHaveBeenCalledWith({
      where: { id: 'account-old' },
    });
    // The new row still ends up CONNECTED with the real nick's identity.
    expect(connectionStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'account-1', connectionId: CONNECTION_ID },
        data: expect.objectContaining({
          status: 'CONNECTED',
          externalUserId: 'zalo-123',
        }),
      }),
    );
  });

  it('never reparents another owner contact history on QR reconnect', async () => {
    connectionStore.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'account-old', userId: 'other-tenant' })
      .mockResolvedValueOnce({ userId: 'user-a' });
    await expect(
      service['persistConnected']('account-1', {
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
        displayName: 'Test',
        avatarUrl: null,
        connectionMethod: 'zca-js-qr',
        credential: 'test-only',
        connectedAt: new Date(),
        lastSeenAt: new Date(),
      }),
    ).rejects.toThrow('another user');
    expect(prisma.zaloFriend.updateMany).not.toHaveBeenCalled();
    expect(conversationStore.updateMany).not.toHaveBeenCalled();
    expect(connectionStore.delete).not.toHaveBeenCalled();
  });

  it('allows a second nick while one is already connected', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({ status: 'CONNECTED', externalUserId: 'zalo-123' }),
    ]);
    connector.getConnectionStatus.mockResolvedValue(null);
    connectionStore.create.mockResolvedValue({ id: 'account-2' });
    connector.startConnection.mockResolvedValue({
      connectionId: CONNECTION_ID,
      status: 'waiting_for_qr_scan',
      qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
      expiresAt: '2026-10-02T12:01:40.000Z',
    });

    await expect(service.connect('user-a')).resolves.toEqual(
      expect.objectContaining({ accountId: 'account-2' }),
    );
  });

  it('blocks a second QR challenge while one is still pending', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({
        status: 'WAITING_FOR_QR_SCAN',
        challengeExpiresAt: new Date(Date.now() + 60_000),
      }),
    ]);

    await expect(service.connect('user-a')).rejects.toThrow(
      'A Zalo Personal connection is already in progress',
    );
    expect(connector.startConnection).not.toHaveBeenCalled();
  });

  it('refuses to link past the per-user nick limit', async () => {
    config.get.mockReturnValue(1);
    const limited = new ZaloPersonalService(
      prisma as never,
      encryption as never,
      config as never,
      connector,
    );
    connectionStore.findMany.mockResolvedValue([
      row({ status: 'CONNECTED', externalUserId: 'zalo-123' }),
    ]);
    connector.getConnectionStatus.mockResolvedValue(null);

    await expect(limited.connect('user-a')).rejects.toThrow('tối đa 1 nick');
    expect(connector.startConnection).not.toHaveBeenCalled();
  });

  it('marks an expired QR challenge and stops its runtime', async () => {
    connectionStore.findMany.mockResolvedValue([
      row({
        status: 'WAITING_FOR_QR_SCAN',
        connectionId: CONNECTION_ID,
        challengeExpiresAt: new Date(Date.now() - 1),
      }),
    ]);
    connector.disconnect.mockResolvedValue();

    await expect(service.getConnectionStatus('user-a')).resolves.toEqual({
      connected: false,
      usable: false,
      status: 'expired',
    });
    expect(connector.disconnect).toHaveBeenCalledWith({
      userId: 'user-a',
      connectionId: CONNECTION_ID,
    });
    expect(connectionStore.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'account-1',
        status: { in: ['CONNECTING', 'WAITING_FOR_QR_SCAN'] },
      },
      data: { status: 'EXPIRED', challengeExpiresAt: null },
    });
  });

  it('unlinks one nick without touching the others', async () => {
    connectionStore.findFirst.mockResolvedValue({
      id: 'account-2',
      connectionId: CONNECTION_ID,
    });
    connector.disconnect.mockResolvedValue();

    await expect(
      service.disconnectAccount('user-a', 'account-2'),
    ).resolves.toEqual({ connected: false, status: 'disconnected' });
    expect(connectionStore.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'account-2', userId: 'user-a' },
      }),
    );
    // Soft-disconnect: the row (and its conversations/messages, which
    // cascade off its id) stays — only the live-session fields clear.
    expect(connectionStore.deleteMany).not.toHaveBeenCalled();
    expect(connectionStore.updateMany).toHaveBeenCalledWith({
      where: { id: 'account-2' },
      data: {
        status: 'DISCONNECTED',
        connectionId: null,
        encryptedCredential: null,
        challengeExpiresAt: null,
      },
    });
  });

  it('rejects unlinking a nick that belongs to someone else', async () => {
    connectionStore.findFirst.mockResolvedValue(null);

    await expect(
      service.disconnectAccount('user-a', 'account-2'),
    ).rejects.toThrow('Không tìm thấy nick Zalo.');
    expect(connectionStore.deleteMany).not.toHaveBeenCalled();
    expect(connectionStore.updateMany).not.toHaveBeenCalled();
  });

  it('disconnects every runtime and soft-disconnects only the authenticated user rows', async () => {
    connectionStore.findMany.mockResolvedValue([
      { connectionId: CONNECTION_ID },
      { connectionId: null },
    ]);
    connector.disconnect.mockResolvedValue();

    await expect(service.disconnect('user-a')).resolves.toEqual({
      connected: false,
      status: 'disconnected',
    });
    expect(connector.disconnect).toHaveBeenCalledTimes(2);
    expect(connectionStore.deleteMany).not.toHaveBeenCalled();
    expect(connectionStore.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-a' },
      data: {
        status: 'DISCONNECTED',
        connectionId: null,
        encryptedCredential: null,
        challengeExpiresAt: null,
      },
    });
    expect(connectionStore.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-b' } }),
    );
  });

  it('keeps disconnect idempotent when no row exists', async () => {
    connector.disconnect.mockResolvedValue();

    await expect(service.disconnect('user-a')).resolves.toEqual({
      connected: false,
      status: 'disconnected',
    });
    expect(connectionStore.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-a' },
      data: {
        status: 'DISCONNECTED',
        connectionId: null,
        encryptedCredential: null,
        challengeExpiresAt: null,
      },
    });
  });

  it('checks the live connector before reporting an already connected account', async () => {
    const connected = row({
      status: 'CONNECTED',
      connectionId: CONNECTION_ID,
      externalUserId: 'zalo-123',
      encryptedCredential: 'encrypted:cred',
    });
    connectionStore.findFirst.mockResolvedValue(connected);
    connectionStore.findUnique.mockResolvedValue(connected);
    connector.getConnectionStatus.mockResolvedValue({
      connected: true,
      state: 'CONNECTED',
    });
    const result = await service.reconnectAccount('user-a', 'account-1');
    expect(result.status).toBe('connected');
    expect(connector.disconnect).not.toHaveBeenCalled();
    expect(connector.getConnectionStatus).toHaveBeenCalledTimes(1);
  });

  it('refuses to reconnect a nick with no stored session', async () => {
    connectionStore.findFirst.mockResolvedValue(
      row({ status: 'DISCONNECTED', connectionId: null }),
    );

    await expect(
      service.reconnectAccount('user-a', 'account-1'),
    ).rejects.toThrow('cần quét lại mã QR');
    expect(connector.disconnect).not.toHaveBeenCalled();
  });

  it('asks the bounded connector to restore an errored session without resetting its retry budget', async () => {
    connectionStore.findFirst.mockResolvedValue(
      row({
        status: 'ERROR',
        connectionId: CONNECTION_ID,
        encryptedCredential: 'encrypted:cred',
      }),
    );
    connector.disconnect.mockResolvedValue();
    connector.getConnectionStatus.mockResolvedValue({
      connected: true,
      state: 'CONNECTED',
      externalUserId: 'zalo-123',
    });
    connectionStore.findUnique.mockResolvedValue(
      row({
        status: 'CONNECTED',
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
      }),
    );

    const result = await service.reconnectAccount('user-a', 'account-1');

    expect(connector.disconnect).not.toHaveBeenCalled();
    expect(connector.getConnectionStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-a',
        connectionId: CONNECTION_ID,
        credential: 'cred',
      }),
    );
    expect(result.status).toBe('connected');
  });

  it('does not reuse terminal credentials and keeps the legacy expired status', async () => {
    connectionStore.findFirst.mockResolvedValue(
      row({
        status: 'EXPIRED',
        connectionId: CONNECTION_ID,
        externalUserId: 'zalo-123',
        encryptedCredential: 'encrypted:dead',
      }),
    );
    const result = await service.reconnectAccount('user-a', 'account-1');
    expect(result).toMatchObject({
      connected: false,
      status: 'expired',
      authRequired: true,
      accountId: 'account-1',
    });
    expect(connector.getConnectionStatus).not.toHaveBeenCalled();
    expect(connector.disconnect).not.toHaveBeenCalled();
    expect(encryption.decrypt).not.toHaveBeenCalled();
    expect(connectionStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'account-1',
          status: 'EXPIRED',
          connectionId: CONNECTION_ID,
        }),
        data: { encryptedCredential: null },
      }),
    );
  });

  it('clears only the rejected runtime credential without deleting account data', async () => {
    await service['persistState']('account-1', {
      connectionId: CONNECTION_ID,
      state: 'AUTH_REQUIRED',
    });
    expect(connectionStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'account-1', connectionId: CONNECTION_ID },
        data: expect.objectContaining({
          status: 'EXPIRED',
          encryptedCredential: null,
        }),
      }),
    );
    expect(connectionStore.delete).not.toHaveBeenCalled();
    expect(conversationStore.updateMany).not.toHaveBeenCalled();
  });

  it('uses a fresh QR on the original expired account without moving history', async () => {
    const expired = row({
      status: 'EXPIRED',
      connectionId: CONNECTION_ID,
      externalUserId: 'zalo-123',
      encryptedCredential: 'encrypted:dead',
    });
    connectionStore.findMany.mockResolvedValue([expired]);
    connectionStore.findFirst.mockResolvedValue(expired);
    connector.startConnection.mockImplementationOnce(async (context) => {
      await context.lifecycle!.onStateChange({
        connectionId: '22222222-2222-4222-8222-222222222222',
        state: 'CONNECTING',
      });
      return {
        connectionId: '22222222-2222-4222-8222-222222222222',
        status: 'waiting_for_qr_scan',
        qrCode: 'data:image/png;base64,test',
        expiresAt: new Date(Date.now() + 100000).toISOString(),
      };
    });
    const result = await service.connect('user-a');
    expect(result.accountId).toBe('account-1');
    expect(connectionStore.create).not.toHaveBeenCalled();
    expect(connectionStore.delete).not.toHaveBeenCalled();
    expect(conversationStore.updateMany).not.toHaveBeenCalled();
    expect(connector.getConnectionStatus).not.toHaveBeenCalled();
    const claim = connectionStore.updateMany.mock.calls.find(
      ([args]) => args.data.status === 'CONNECTING',
    )?.[0];
    expect(claim.data).not.toHaveProperty('externalUserId');
    expect(claim.data).not.toHaveProperty('displayName');
  });

  it('does not replace another identity when reauthenticating an existing account', async () => {
    connectionStore.findUnique.mockResolvedValueOnce({
      externalUserId: 'original-nick',
    });
    await expect(
      service['persistConnected']('account-1', {
        connectionId: CONNECTION_ID,
        externalUserId: 'different-nick',
        displayName: 'Test',
        avatarUrl: null,
        connectionMethod: 'zca-js-qr',
        credential: 'test',
        connectedAt: new Date(),
        lastSeenAt: new Date(),
      }),
    ).rejects.toThrow();
    expect(connectionStore.updateMany).not.toHaveBeenCalled();
    expect(connectionStore.delete).not.toHaveBeenCalled();
  });

  it('coalesces concurrent QR requests before creating a connector', async () => {
    connector.startConnection.mockResolvedValueOnce({
      connectionId: CONNECTION_ID,
      status: 'waiting_for_qr_scan',
      qrCode: 'test-only',
      expiresAt: new Date(Date.now() + 100000).toISOString(),
    });
    const [first, second] = await Promise.all([
      service.connect('user-a'),
      service.connect('user-a'),
    ]);
    expect(first).toEqual(second);
    expect(connector.startConnection).toHaveBeenCalledTimes(1);
    expect(connectionStore.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a QR request for an account outside the authenticated owner', async () => {
    await expect(
      service.connect('user-a', 'another-owner-account'),
    ).rejects.toThrow('Không tìm thấy');
    expect(connector.startConnection).not.toHaveBeenCalled();
  });

  it('completes QR reauthentication on the same account without reparenting or deleting data', async () => {
    connectionStore.findUnique.mockResolvedValue(
      row({ id: 'account-1', externalUserId: 'zalo-123' }),
    );
    await service['persistConnected']('account-1', {
      connectionId: CONNECTION_ID,
      externalUserId: 'zalo-123',
      displayName: 'Zalo User',
      avatarUrl: null,
      connectionMethod: 'zca-js-qr',
      credential: 'new-test-only-cookie',
      connectedAt: new Date(),
      lastSeenAt: new Date(),
    });
    expect(connectionStore.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'account-1', connectionId: CONNECTION_ID },
        data: expect.objectContaining({
          status: 'CONNECTED',
          encryptedCredential: 'encrypted:new-test-only-cookie',
        }),
      }),
    );
    expect(connectionStore.delete).not.toHaveBeenCalled();
    expect(conversationStore.updateMany).not.toHaveBeenCalled();
  });

  it('returns safe 501 before database access when the feature is disabled', async () => {
    const disabled = new ZaloPersonalService(
      prisma as never,
      encryption as never,
      config as never,
      new UnconfiguredZaloPersonalConnector(),
    );

    await expect(disabled.connect('user-a')).rejects.toEqual(
      new NotImplementedException('Zalo Personal connector is not configured'),
    );
    expect(connectionStore.findMany).not.toHaveBeenCalled();
  });
});
