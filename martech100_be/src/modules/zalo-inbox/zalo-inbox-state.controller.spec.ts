import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ZaloInboxStateController } from './zalo-inbox-state.controller';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';

describe('C1 HTTP DTO contract (isolated app, mock providers)', () => {
  let app: INestApplication;
  const id = '00000000-0000-4000-8000-000000000001';
  const requestId = '00000000-0000-4000-8000-000000000002';
  const state = {
    preferences: jest.fn().mockResolvedValue({ mode: 'LOCAL' }),
    patch: jest.fn().mockResolvedValue({ mode: 'LOCAL' }),
    messageState: jest.fn().mockResolvedValue({ status: 'SENT' }),
    sendStatus: jest.fn().mockResolvedValue({ status: 'UNCERTAIN' }),
  };
  const actions = {
    execute: jest.fn(async (_owner, _request, _payload, _flight, work) =>
      work(),
    ),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ZaloInboxStateController],
      providers: [
        { provide: ZaloInboxStateService, useValue: state },
        { provide: ZaloInboxActionsService, useValue: actions },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { id: 'employee' };
      next();
    });
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());
  it('serves local preferences and durable message/send status under actor identity', async () => {
    await request(app.getHttpServer())
      .get(`/inbox/zalo/conversations/${id}/preferences`)
      .expect(200);
    expect(state.preferences).toHaveBeenCalledWith('employee', id);
    await request(app.getHttpServer())
      .get(`/inbox/zalo/messages/${id}/status`)
      .expect(200);
    expect(state.messageState).toHaveBeenCalledWith('employee', id);
    await request(app.getHttpServer())
      .get(`/inbox/zalo/send-attempts/${requestId}`)
      .expect(200);
    expect(state.sendStatus).toHaveBeenCalledWith('employee', requestId);
  });
  it('keeps local mutations independent of remote actions, native explicitly idempotent', async () => {
    await request(app.getHttpServer())
      .patch(`/inbox/zalo/conversations/${id}/preferences`)
      .send({ muted: true, durationSeconds: 60 })
      .expect(200);
    expect(state.patch).toHaveBeenCalledWith(
      'employee',
      id,
      expect.objectContaining({ muted: true, syncToZalo: false }),
    );
    expect(actions.execute).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .patch(`/inbox/zalo/conversations/${id}/preferences`)
      .send({ pinned: true, syncToZalo: true, requestId })
      .expect(200);
    expect(actions.execute).toHaveBeenCalledWith(
      'employee',
      requestId,
      expect.any(Array),
      expect.any(Function),
      expect.any(Function),
    );
  });
  it.each([
    { muted: 'true' },
    { muted: true, durationSeconds: 0 },
    { syncToZalo: true, pinned: true },
    { unread: 1 },
    { pinned: true, extra: 'invalid' },
  ])('rejects invalid DTO %j', async (body) => {
    await request(app.getHttpServer())
      .patch(`/inbox/zalo/conversations/${id}/preferences`)
      .send(body)
      .expect(400);
    expect(state.patch).not.toHaveBeenCalled();
  });
  it('rejects invalid internal UUIDs', async () => {
    await request(app.getHttpServer())
      .get('/inbox/zalo/messages/not-uuid/status')
      .expect(400);
    expect(state.messageState).not.toHaveBeenCalled();
  });
});
