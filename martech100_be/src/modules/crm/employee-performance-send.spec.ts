import { InboxController } from '../inbox/inbox.controller';
import { ZaloInboxController } from '../zalo-inbox/zalo-inbox.controller';
import { MessageOrigin } from './dto/employee-performance.dto';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';

describe('Confirmed send attribution at authenticated API boundary (mock provider)', () => {
  const actor = { id: 'jwt-employee' } as any;
  const context = { scope: { userId: actor.id }, origin: MessageOrigin.HUMAN };
  let recorder: any;
  beforeEach(() => {
    recorder = {
      prepare: jest.fn().mockResolvedValue(context),
      confirmed: jest.fn().mockResolvedValue(undefined),
    };
  });
  it('records Facebook JWT actor only after a successful provider call', async () => {
    const sync = {
      sendMessage: jest.fn().mockResolvedValue([{ id: 'confirmed-fb' }]),
    };
    const access = {
      assertFacebookReply: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new InboxController(
      {} as any,
      sync as any,
      {} as any,
      access as any,
      {} as any,
      recorder,
    );
    await controller.sendMessage(actor, {
      pageId: 'external-page',
      recipientId: 'peer',
      message: 'mock',
      origin: MessageOrigin.HUMAN,
    });
    expect(recorder.prepare).toHaveBeenCalledWith(
      actor.id,
      MessageOrigin.HUMAN,
    );
    expect(recorder.confirmed).toHaveBeenCalledWith(
      context,
      'FACEBOOK',
      'external-page',
      'confirmed-fb',
    );
  });
  it('does not record or retry a failed send', async () => {
    const sync = {
      sendMessage: jest.fn().mockRejectedValue(new Error('mock failure')),
    };
    const controller = new InboxController(
      {} as any,
      sync as any,
      {} as any,
      { assertFacebookReply: jest.fn() } as any,
      {} as any,
      recorder,
    );
    await expect(
      controller.sendMessage(actor, {
        pageId: 'p',
        recipientId: 'r',
        message: 'mock',
      }),
    ).rejects.toThrow();
    expect(recorder.confirmed).not.toHaveBeenCalled();
    expect(sync.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('does not dispatch or attribute unauthorized Facebook sends', async () => {
    const sync = { sendMessage: jest.fn() };
    const controller = new InboxController(
      {} as any,
      sync as any,
      {} as any,
      {
        assertFacebookReply: jest.fn().mockRejectedValue(new Error('denied')),
      } as any,
      {} as any,
      recorder,
    );
    await expect(
      controller.sendMessage(actor, {
        pageId: 'p',
        recipientId: 'r',
        message: 'mock',
      }),
    ).rejects.toThrow();
    expect(sync.sendMessage).not.toHaveBeenCalled();
    expect(recorder.prepare).not.toHaveBeenCalled();
  });
  it('records Zalo C1 confirmation and binds origin to the request payload', async () => {
    const state = {
      send: jest
        .fn()
        .mockResolvedValue({ sent: true, messageId: 'confirmed-zalo' }),
    };
    const sync = { sendMessage: jest.fn() };
    const controller = new ZaloInboxController(
      {} as any,
      sync as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      state as any,
      recorder,
    );
    await controller.sendMessage(actor, {
      accountId: 'account',
      threadId: 'peer',
      requestId: 'request',
      message: 'mock',
      origin: MessageOrigin.HUMAN,
    });
    expect(state.send.mock.calls[0][4].origin).toBe(MessageOrigin.HUMAN);
    expect(recorder.confirmed).toHaveBeenCalledWith(
      context,
      'ZALO',
      'account',
      'confirmed-zalo',
    );
    expect(sync.sendMessage).not.toHaveBeenCalled();
  });

  it('includes Zalo mentions in the idempotency payload and sends them with origin attribution', async () => {
    const state = {
      send: jest.fn(
        async (_user, _account, _thread, _request, _payload, work) => work(),
      ),
    };
    const sync = {
      sendMessage: jest
        .fn()
        .mockResolvedValue({ sent: true, messageId: 'confirmed-zalo' }),
    };
    const controller = new ZaloInboxController(
      {} as never,
      sync as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      state as never,
      recorder,
    );
    const mentions = [{ pos: 0, uid: 'peer', len: 5 }];
    await controller.sendMessage(actor, {
      accountId: 'account',
      threadId: 'group',
      requestId: 'request',
      message: '@peer hello',
      origin: MessageOrigin.HUMAN,
      mentions,
    });
    expect(state.send.mock.calls[0][4]).toMatchObject({
      origin: MessageOrigin.HUMAN,
      mentions,
    });
    expect(sync.sendMessage).toHaveBeenCalledWith(
      actor.id,
      'account',
      'group',
      '@peer hello',
      undefined,
      undefined,
      mentions,
    );
    expect(recorder.confirmed).toHaveBeenCalledWith(
      context,
      'ZALO',
      'account',
      'confirmed-zalo',
    );
  });

  it.each([
    ['ZALO_UPSTREAM_HTTP_403', 502, 'FAILED'],
    ['ZALO_RATE_LIMITED', 429, 'FAILED'],
    ['ZALO_ACCOUNT_OFFLINE', 503, 'FAILED'],
    ['ZALO_UPSTREAM_HTTP_500', 502, 'UNCERTAIN'],
    ['ZALO_UPSTREAM_HTTP_408', 502, 'UNCERTAIN'],
  ])(
    'returns an HTTP failure for a durable failed attempt %s and records no confirmation',
    async (errorCode, httpStatus, attemptStatus) => {
      const state = {
        send: jest.fn().mockResolvedValue({
          status: attemptStatus,
          sent: false,
          messageId: null,
          errorCode,
        }),
      };
      const sync = { sendMessage: jest.fn() };
      const controller = new ZaloInboxController(
        {} as never,
        sync as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        state as never,
        recorder,
      );
      const rejected = await controller
        .sendMessage(actor, {
          accountId: 'account',
          threadId: 'peer',
          requestId: 'request',
          message: 'mock',
        })
        .then(
          () => undefined,
          (error) => error,
        );
      expect(rejected).toMatchObject({
        status: httpStatus,
        response: { status: attemptStatus, sent: false, errorCode },
      });
      const json = jest.fn(),
        status = jest.fn(() => ({ json }));
      new HttpExceptionFilter().catch(rejected, {
        switchToHttp: () => ({
          getResponse: () => ({ status }),
          getRequest: () => ({ path: '/inbox/zalo/messages' }),
        }),
      } as never);
      expect(status).toHaveBeenCalledWith(httpStatus);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: errorCode,
          details: expect.objectContaining({
            status: attemptStatus,
            sent: false,
          }),
        }),
      );
      expect(recorder.confirmed).not.toHaveBeenCalled();
      expect(sync.sendMessage).not.toHaveBeenCalled();
    },
  );
});
