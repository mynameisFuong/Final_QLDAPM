import { HttpException } from '@nestjs/common';
import { ZaloApiError } from 'zca-js';
import {
  bulkDeadline,
  classifyBulkError,
  failureDetail,
  ZaloBulkAdapter,
} from './zalo-bulk.adapter';
import { BulkProviderError } from './zalo-bulk.types';
import { ZaloConfirmedSendPersistenceError } from '../zalo-personal/zalo-send-confirmation';

describe('bulk adapter (no Zalo network calls)', () => {
  const prisma = {
    zaloPersonalConnection: { findFirst: jest.fn() },
    zaloBulkAsset: { findUnique: jest.fn() },
  };
  const connector = {
    findContactByPhone: jest.fn(),
    getConnectionStatus: jest.fn(),
  };
  const sync = {
    sendMessage: jest.fn(),
    ensureDirectConversation: jest.fn(),
  };
  const adapter = new ZaloBulkAdapter(
    prisma as never,
    connector as never,
    sync as never,
  );
  beforeEach(() => jest.resetAllMocks());

  it('uses only the explicitly selected owned account', async () => {
    prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
      connectionId: 'session',
      status: 'CONNECTED',
    });
    connector.getConnectionStatus.mockResolvedValue({
      connected: true,
      state: 'CONNECTED',
    });
    await expect(adapter.ready('owner', 'selected-account')).resolves.toBe(
      'session',
    );
    expect(
      prisma.zaloPersonalConnection.findFirst.mock.calls[0][0].where,
    ).toEqual({ id: 'selected-account', userId: 'owner' });
    connector.findContactByPhone.mockResolvedValue(null);
    await expect(adapter.lookup('session', '+84901234567')).resolves.toBeNull();
    expect(connector.findContactByPhone).toHaveBeenCalledWith(
      'session',
      '84901234567',
      { rawErrors: true, includeFriendship: false },
    );
  });
  it('creates the direct thread before dispatch and never fails the send because of it', async () => {
    sync.ensureDirectConversation.mockResolvedValueOnce(undefined);
    await expect(
      adapter.prepare('account', '12345', 'Khách'),
    ).resolves.toBeUndefined();
    expect(sync.ensureDirectConversation).toHaveBeenCalledWith(
      'account',
      '12345',
      'Khách',
    );
    sync.ensureDirectConversation.mockRejectedValueOnce(new Error('db down'));
    await expect(
      adapter.prepare('account', '12345', null),
    ).resolves.toBeUndefined();
  });
  it('never treats absence of a provider confirmation as success', async () => {
    sync.sendMessage.mockResolvedValue({ messageId: null });
    await expect(
      adapter.send('owner', 'selected', '12345', 'exact text'),
    ).rejects.toMatchObject({ code: 'SEND_UNCONFIRMED', pause: false });
    expect(sync.sendMessage).toHaveBeenCalledTimes(1);
    expect(sync.sendMessage).toHaveBeenCalledWith(
      'owner',
      'selected',
      '12345',
      'exact text',
      undefined,
      undefined,
      undefined,
      undefined,
      'USER',
    );
  });
  it('retains real provider evidence if inbox persistence failed', async () => {
    sync.sendMessage.mockRejectedValue(
      new ZaloConfirmedSendPersistenceError('confirmed-123'),
    );
    await expect(
      adapter.send('owner', 'selected', '12345', 'exact text'),
    ).resolves.toEqual({
      messageId: 'confirmed-123',
      warning: 'INBOX_PERSISTENCE_FAILED',
    });
  });
  it('separates not found, recipient rejection, protection, and unknown errors', () => {
    expect(
      classifyBulkError(new ZaloApiError('not found', 216), true),
    ).toMatchObject({ outcome: 'NOT_FOUND', pause: false });
    expect(
      classifyBulkError(new ZaloApiError('cannot receive', 123)),
    ).toMatchObject({ outcome: 'CANNOT_MESSAGE', pause: false });
    expect(
      classifyBulkError(new HttpException('rate limit', 429)),
    ).toMatchObject({
      code: 'PROVIDER_RATE_LIMITED',
      pause: true,
      safeToRetry: true,
      backoff: true,
    });
    expect(
      classifyBulkError(new Error('Tài khoản bị tạm khóa do spam')),
    ).toMatchObject({
      code: 'PROVIDER_PROTECTION',
      pause: true,
      safeToRetry: false,
      backoff: false,
    });
    expect(
      classifyBulkError(new Error('private URL cookie=secret')),
    ).toMatchObject({
      code: 'PROVIDER_UNKNOWN_ERROR',
      pause: false,
      safeToRetry: false,
      backoff: false,
    });
    expect(classifyBulkError(new Error('socket hang up'), true)).toMatchObject({
      code: 'LOOKUP_CONNECTION_ERROR',
      outcome: 'CONNECTION_ERROR',
      safeToRetry: true,
      pause: false,
      backoff: false,
    });
    expect(
      classifyBulkError(new Error('private URL cookie=secret')).message,
    ).not.toContain('secret');
  });
  it('local quota and offline sessions are rejected before dispatch and back off', () => {
    expect(
      classifyBulkError(
        new HttpException({ error: 'ZALO_LOCAL_SEND_RATE_LIMIT' }, 429),
      ),
    ).toMatchObject({ safeToRetry: true, backoff: true });
    expect(
      classifyBulkError(
        new HttpException({ error: 'ZALO_SESSION_OFFLINE' }, 503),
      ),
    ).toMatchObject({
      code: 'ACCOUNT_OFFLINE',
      safeToRetry: true,
      backoff: true,
    });
    expect(
      classifyBulkError(
        new HttpException({ error: 'ZALO_THREAD_TYPE_CONFLICT' }, 409),
      ),
    ).toMatchObject({
      outcome: 'UNVERIFIED',
      safeToRetry: false,
      backoff: false,
      pause: false,
    });
  });
  it('separates a search-restricted number from not found, blocked strangers, connection and unknown failures', () => {
    expect(
      classifyBulkError(
        new ZaloApiError('Số điện thoại 0901234567 bị chặn', 212),
        true,
      ),
    ).toMatchObject({
      code: 'ZALO_SEARCH_RESTRICTED',
      outcome: 'SEARCH_RESTRICTED',
      providerCode: '212',
      pause: false,
      safeToRetry: false,
      backoff: false,
      detail: 'Số điện thoại *** bị chặn',
    });
    expect(
      classifyBulkError(
        new ZaloApiError(
          'Người dùng không cho phép tìm kiếm bằng số điện thoại',
        ),
        true,
      ),
    ).toMatchObject({ outcome: 'SEARCH_RESTRICTED' });
    expect(
      classifyBulkError(new ZaloApiError('not found', 216), true),
    ).toMatchObject({ outcome: 'NOT_FOUND', code: 'ZALO_USER_NOT_FOUND' });
    expect(
      classifyBulkError(new ZaloApiError('cannot receive', 123)),
    ).toMatchObject({
      outcome: 'CANNOT_MESSAGE',
      code: 'RECIPIENT_CANNOT_MESSAGE',
      providerCode: '123',
    });
    expect(
      classifyBulkError(
        Object.assign(new Error('x'), { code: 'ECONNRESET' }),
        true,
      ),
    ).toMatchObject({
      outcome: 'CONNECTION_ERROR',
      providerCode: 'ECONNRESET',
    });
    expect(
      classifyBulkError(
        Object.assign(new TypeError('boom'), { cause: { code: 'ENOTFOUND' } }),
        true,
      ),
    ).toMatchObject({ outcome: 'CONNECTION_ERROR', providerCode: 'ENOTFOUND' });
    expect(
      classifyBulkError(new ZaloApiError('lỗi lạ', 999), true),
    ).toMatchObject({
      code: 'PROVIDER_UNKNOWN_ERROR',
      outcome: 'UNVERIFIED',
      providerCode: '999',
      safeToRetry: true,
      pause: false,
      backoff: false,
      detail: 'lỗi lạ',
    });
    expect(classifyBulkError(new ZaloApiError('lỗi lạ', 212))).toMatchObject({
      outcome: 'UNKNOWN_ERROR',
      pause: false,
    });
    expect(
      classifyBulkError(
        new ZaloApiError('Zalo: Bạn đang bị chặn nhắn tin với người lạ.', 802),
      ),
    ).toMatchObject({
      code: 'STRANGER_MESSAGE_BLOCKED',
      providerCode: '802',
      pause: true,
      safeToRetry: true,
      backoff: false,
    });
    expect(
      classifyBulkError(
        new ZaloApiError('Zalo: Bạn đang bị cấm nhắn tin cho người lạ.', 120),
      ),
    ).toMatchObject({
      code: 'STRANGER_MESSAGE_BLOCKED',
      providerCode: '120',
      pause: true,
      safeToRetry: true,
      backoff: false,
    });
    expect(
      classifyBulkError(
        new ZaloApiError(
          'Tìm số điện thoại quá nhiều lần trong 1 giờ có thể bị xem là hoạt động bất thường',
          312,
        ),
        true,
      ),
    ).toMatchObject({
      code: 'LOOKUP_HOURLY_LIMIT',
      providerCode: '312',
      pause: false,
      safeToRetry: true,
      backoff: true,
      retryAfterMs: 65 * 60_000,
    });
    expect(
      classifyBulkError(
        new ZaloApiError(
          'Tìm số điện thoại quá nhiều lần trong 1 ngày có thể bị xem là hoạt động bất thường',
          313,
        ),
        true,
      ),
    ).toMatchObject({
      code: 'LOOKUP_DAILY_LIMIT',
      providerCode: '313',
      pause: true,
      safeToRetry: true,
      backoff: false,
    });
    for (const code of [119, 122, 127]) {
      expect(
        classifyBulkError(new ZaloApiError('Không thể nhận tin nhắn', code)),
      ).toMatchObject({
        code: 'RECIPIENT_CANNOT_MESSAGE',
        outcome: 'CANNOT_MESSAGE',
        providerCode: String(code),
        pause: false,
      });
    }
    expect(
      classifyBulkError(
        new ZaloApiError(
          'Người dùng này đã bị chặn do vi phạm chính sách của Zalo',
          210,
        ),
        true,
      ),
    ).toMatchObject({
      code: 'RECIPIENT_ACCOUNT_BLOCKED',
      outcome: 'CANNOT_MESSAGE',
      providerCode: '210',
      pause: false,
      safeToRetry: false,
    });
    expect(
      classifyBulkError(new ZaloApiError('Số điện thoại không hợp lệ', 219), true),
    ).toMatchObject({
      code: 'ZALO_USER_NOT_FOUND',
      outcome: 'NOT_FOUND',
      providerCode: '219',
      pause: false,
      safeToRetry: false,
    });
  });
  it('only Zalo API messages are persisted as detail, never raw transport errors', () => {
    expect(failureDetail(new Error('cookie=secret'))).toBeNull();
    expect(failureDetail(new ZaloApiError('a\u0000b   c'))).toBe('a b c');
    expect(failureDetail(new ZaloApiError('x'.repeat(400)))).toHaveLength(255);
  });
  it('releases the worker when a lookup hangs, classifying it as a retryable connection error', async () => {
    connector.findContactByPhone.mockReturnValue(new Promise(() => undefined));
    jest.useFakeTimers();
    const pending = expect(
      adapter.lookup('session', '+84901234567'),
    ).rejects.toMatchObject({
      code: 'LOOKUP_TIMEOUT',
      outcome: 'CONNECTION_ERROR',
      safeToRetry: true,
      pause: false,
      backoff: false,
    });
    await jest.advanceTimersByTimeAsync(10_001);
    await pending;
    jest.useRealTimers();
  });
  it('bounds the connection status check', async () => {
    prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
      connectionId: 'session',
      status: 'CONNECTED',
    });
    connector.getConnectionStatus.mockReturnValue(new Promise(() => undefined));
    jest.useFakeTimers();
    const pending = expect(
      adapter.ready('owner', 'account'),
    ).rejects.toMatchObject({
      code: 'ACCOUNT_STATUS_TIMEOUT',
      backoff: true,
      safeToRetry: true,
    });
    await jest.advanceTimersByTimeAsync(5_001);
    await pending;
    jest.useRealTimers();
  });
  it('times out without retrying the pending send, but a read-only lookup may retry', async () => {
    await expect(
      bulkDeadline(new Promise(() => undefined), 5),
    ).rejects.toMatchObject({ code: 'PROVIDER_TIMEOUT', safeToRetry: false });
    await expect(
      bulkDeadline(
        new Promise(() => undefined),
        5,
        () =>
          new BulkProviderError(
            'LOOKUP_TIMEOUT',
            'CONNECTION_ERROR',
            false,
            null,
            true,
          ),
      ),
    ).rejects.toMatchObject({
      code: 'LOOKUP_TIMEOUT',
      outcome: 'CONNECTION_ERROR',
      safeToRetry: true,
      pause: false,
    });
    await expect(
      bulkDeadline(new Promise(() => undefined), 5),
    ).rejects.toBeInstanceOf(BulkProviderError);
  });

  describe('pictures', () => {
    const stored = {
      data: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]),
      filename: 'image-aaaaaaaaaaaa.jpg',
      contentType: 'image/jpeg',
    };

    it('sends the stored bytes as an attachment-only message to the same thread and loads them once', async () => {
      prisma.zaloBulkAsset.findUnique.mockResolvedValue(stored);
      sync.sendMessage.mockResolvedValue({ messageId: 'photo-1' });
      const fresh = new ZaloBulkAdapter(
        prisma as never,
        connector as never,
        sync as never,
      );
      await expect(
        fresh.sendImage('owner', 'selected', '12345', 'asset-1'),
      ).resolves.toEqual({ messageId: 'photo-1', warning: null });
      await fresh.sendImage('owner', 'selected', '67890', 'asset-1');
      expect(prisma.zaloBulkAsset.findUnique).toHaveBeenCalledTimes(1);
      expect(sync.sendMessage).toHaveBeenNthCalledWith(
        1,
        'owner',
        'selected',
        '12345',
        '',
        {
          buffer: stored.data,
          filename: stored.filename,
          contentType: stored.contentType,
        },
        undefined,
        undefined,
        undefined,
        'USER',
      );
    });

    it('rejects a picture whose stored copy is gone before calling Zalo', async () => {
      prisma.zaloBulkAsset.findUnique.mockResolvedValue(null);
      const fresh = new ZaloBulkAdapter(
        prisma as never,
        connector as never,
        sync as never,
      );
      await expect(
        fresh.sendImage('owner', 'selected', '12345', 'missing'),
      ).rejects.toMatchObject({
        code: 'IMAGE_ASSET_MISSING',
        outcome: 'UNVERIFIED',
        pause: false,
      });
      expect(sync.sendMessage).not.toHaveBeenCalled();
    });

    it('never treats a photo without a provider id as sent, and keeps evidence if inbox persistence failed', async () => {
      prisma.zaloBulkAsset.findUnique.mockResolvedValue(stored);
      const fresh = new ZaloBulkAdapter(
        prisma as never,
        connector as never,
        sync as never,
      );
      sync.sendMessage.mockResolvedValueOnce({ messageId: null });
      await expect(
        fresh.sendImage('owner', 'selected', '12345', 'asset-2'),
      ).rejects.toMatchObject({ code: 'SEND_UNCONFIRMED' });
      sync.sendMessage.mockRejectedValueOnce(
        new ZaloConfirmedSendPersistenceError('photo-9'),
      );
      await expect(
        fresh.sendImage('owner', 'selected', '12345', 'asset-2'),
      ).resolves.toEqual({
        messageId: 'photo-9',
        warning: 'INBOX_PERSISTENCE_FAILED',
      });
    });

    it('gives a photo upload longer than a text send before treating it as unknown', async () => {
      prisma.zaloBulkAsset.findUnique.mockResolvedValue(stored);
      jest.useFakeTimers();
      const fresh = new ZaloBulkAdapter(
        prisma as never,
        connector as never,
        sync as never,
      );
      sync.sendMessage.mockReturnValue(new Promise(() => undefined));
      const outcome = fresh
        .sendImage('owner', 'selected', '12345', 'asset-3')
        .catch((error: unknown) => error);
      await jest.advanceTimersByTimeAsync(31_000);
      let settled = false;
      void outcome.then(() => (settled = true));
      await jest.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(30_000);
      expect(await outcome).toMatchObject({
        code: 'PROVIDER_TIMEOUT',
        safeToRetry: false,
      });
      jest.useRealTimers();
    });
  });
});
