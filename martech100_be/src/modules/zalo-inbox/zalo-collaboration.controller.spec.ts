import {
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ZaloCollaborationController } from './zalo-collaboration.controller';
import { ZaloCollaborationService } from './zalo-collaboration.service';

describe('C2 HTTP contract (isolated mock app)', () => {
  let app: INestApplication;
  const id = '00000000-0000-4000-8000-000000000001';
  const requestId = '00000000-0000-4000-8000-000000000002';
  const base = `/inbox/zalo/conversations/${id}`;
  const service = Object.fromEntries(
    [
      'capabilities',
      'polls',
      'poll',
      'createPoll',
      'changePoll',
      'reminders',
      'saveReminder',
      'cancelReminder',
    ].map((name) => [
      name,
      jest.fn().mockResolvedValue({ mode: 'NATIVE', confirmed: true }),
    ]),
  );
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ZaloCollaborationController],
      providers: [{ provide: ZaloCollaborationService, useValue: service }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalGuards({
      canActivate: (ctx) => {
        const req = ctx.switchToHttp().getRequest();
        if (req.headers.authorization !== 'Bearer mock-jwt')
          throw new UnauthorizedException();
        req.user = { id: 'employee' };
        return true;
      },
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

  it('uses authenticated employee for all read routes and transforms pagination', async () => {
    await request(app.getHttpServer())
      .get('/inbox/zalo/collaboration/capabilities')
      .set('Authorization', 'Bearer mock-jwt')
      .expect(200);
    await request(app.getHttpServer())
      .get(`${base}/polls?page=2&limit=10`)
      .set('Authorization', 'Bearer mock-jwt')
      .expect(200);
    expect(service.polls).toHaveBeenCalledWith(
      'employee',
      id,
      expect.objectContaining({ page: 2, limit: 10 }),
    );
    await request(app.getHttpServer())
      .get(`${base}/polls/123`)
      .set('Authorization', 'Bearer mock-jwt')
      .expect(200);
    expect(service.poll).toHaveBeenCalledWith('employee', id, '123', undefined);
    await request(app.getHttpServer())
      .get(`${base}/reminders`)
      .set('Authorization', 'Bearer mock-jwt')
      .expect(200);
    expect(service.reminders).toHaveBeenCalledWith(
      'employee',
      id,
      expect.objectContaining({ page: 1, limit: 20 }),
    );
  });

  it('maps create/options/vote/close with requestId', async () => {
    await request(app.getHttpServer())
      .post(`${base}/polls`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({
        requestId,
        question: '  Lunch?  ',
        options: [' A ', 'B'],
        allowMultiChoices: true,
        expiresAt: '2099-01-01T08:30:00+07:00',
      })
      .expect(200);
    expect(service.createPoll).toHaveBeenCalledWith(
      'employee',
      id,
      expect.objectContaining({ question: 'Lunch?', options: ['A', 'B'] }),
    );
    await request(app.getHttpServer())
      .post(`${base}/polls/123/options`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId, options: [' C '] })
      .expect(200);
    expect(service.changePoll).toHaveBeenCalledWith(
      'employee',
      id,
      '123',
      expect.objectContaining({ options: ['C'] }),
      'ADD_OPTIONS',
    );
    await request(app.getHttpServer())
      .post(`${base}/polls/123/votes`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId, optionIds: [2] })
      .expect(200);
    expect(service.changePoll).toHaveBeenCalledWith(
      'employee',
      id,
      '123',
      expect.objectContaining({ optionIds: [2] }),
      'VOTE',
    );
    await request(app.getHttpServer())
      .post(`${base}/polls/123/close`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId })
      .expect(200);
    expect(service.changePoll).toHaveBeenCalledWith(
      'employee',
      id,
      '123',
      expect.objectContaining({ requestId }),
      'CLOSE',
    );
  });

  it('maps reminder create/update/cancel without accepting employee or native participant fields', async () => {
    const body = {
      requestId,
      title: ' Meeting ',
      startsAt: '2099-01-01T08:30:00+07:00',
      repeat: 2,
    };
    await request(app.getHttpServer())
      .post(`${base}/reminders`)
      .set('Authorization', 'Bearer mock-jwt')
      .send(body)
      .expect(200);
    expect(service.saveReminder).toHaveBeenCalledWith(
      'employee',
      id,
      expect.objectContaining({ title: 'Meeting', repeat: 2 }),
    );
    await request(app.getHttpServer())
      .patch(`${base}/reminders/r1`)
      .set('Authorization', 'Bearer mock-jwt')
      .send(body)
      .expect(200);
    expect(service.saveReminder).toHaveBeenCalledWith(
      'employee',
      id,
      expect.any(Object),
      'r1',
    );
    await request(app.getHttpServer())
      .post(`${base}/reminders/r1/cancel`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId })
      .expect(200);
    expect(service.cancelReminder).toHaveBeenCalledWith(
      'employee',
      id,
      'r1',
      requestId,
      undefined,
    );
  });

  it('requires authentication', async () => {
    await request(app.getHttpServer()).get(`${base}/polls`).expect(401);
    await request(app.getHttpServer())
      .post(`${base}/reminders`)
      .send({})
      .expect(401);
    expect(service.polls).not.toHaveBeenCalled();
    expect(service.saveReminder).not.toHaveBeenCalled();
  });

  it.each([
    { question: '', options: ['A', 'B'] },
    { question: 'Q', options: ['A'] },
    { question: 'Q', options: ['A', ' A '] },
    { question: 'Q', options: ['A', ' '] },
    { question: 'Q', options: ['A', 2] },
    { question: 'Q', options: ['A', 'B'], isAnonymous: 'true' },
    { question: 'Q', options: ['A', 'B'], requestId: 'bad' },
    { question: 'Q', options: ['A', 'B'], expiresAt: '2099-01-01T08:00:00' },
    {
      question: 'Q',
      options: ['A', 'B'],
      expiresAt: '2099-02-30T08:00:00+07:00',
    },
    { question: 'Q', options: ['A', 'B'], userId: 'another' },
  ])('rejects invalid poll DTO %j', async (body) => {
    await request(app.getHttpServer())
      .post(`${base}/polls`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId, ...body })
      .expect(400);
    expect(service.createPoll).not.toHaveBeenCalled();
  });

  it.each([
    { title: ' ' },
    { startsAt: '2099-01-01T08:30:00' },
    { startsAt: 'bad' },
    { startsAt: '2099-02-30T08:30:00+07:00' },
    { repeat: 4 },
    { repeat: '1' },
    { participants: ['peer'] },
    { mode: 'LOCAL' },
    { requestId: 'bad' },
  ])('rejects invalid/unsupported reminder DTO %j', async (body) => {
    await request(app.getHttpServer())
      .post(`${base}/reminders`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({
        requestId,
        title: 'Meeting',
        startsAt: '2099-01-01T08:30:00+07:00',
        ...body,
      })
      .expect(400);
    expect(service.saveReminder).not.toHaveBeenCalled();
  });

  it.each(
    [[], [0], [1, 1], ['1'], [1.5], [Number.MAX_SAFE_INTEGER + 1]].map(
      (optionIds) => ({ optionIds }),
    ),
  )('rejects invalid votes %j', async ({ optionIds }) => {
    await request(app.getHttpServer())
      .post(`${base}/polls/123/votes`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId, optionIds })
      .expect(400);
    expect(service.changePoll).not.toHaveBeenCalled();
  });

  it('rejects invalid UUID, excessive pagination, missing requestId and extra fields', async () => {
    await request(app.getHttpServer())
      .get('/inbox/zalo/conversations/bad/polls')
      .set('Authorization', 'Bearer mock-jwt')
      .expect(400);
    await request(app.getHttpServer())
      .get(`${base}/reminders?limit=51`)
      .set('Authorization', 'Bearer mock-jwt')
      .expect(400);
    await request(app.getHttpServer())
      .get(`${base}/polls?page=0`)
      .set('Authorization', 'Bearer mock-jwt')
      .expect(400);
    await request(app.getHttpServer())
      .post(`${base}/polls/123/close`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .post(`${base}/polls/123/options`)
      .set('Authorization', 'Bearer mock-jwt')
      .send({ requestId, options: ['C'], voted: true })
      .expect(400);
  });
});
