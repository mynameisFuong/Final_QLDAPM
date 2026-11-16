import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { ZaloFriendsController } from './zalo-friends.controller';
import { ZaloFriendsService } from './zalo-friends.service';
import { ZaloJournalController } from './zalo-journal.controller';
import {
  JOURNAL_PROVIDER,
  UnsupportedJournalProvider,
} from './zalo-journal.provider';

describe('Zalo friends and journal HTTP contracts', () => {
  let app: INestApplication;
  let token: string;
  const base = '/api/v1/integrations/zalo-personal';
  const accountId = '11111111-1111-4111-8111-111111111111';
  const tagId = '22222222-2222-4222-8222-222222222222';
  const secondTagId = '33333333-3333-4333-8333-333333333333';
  const friends = {
    list: jest.fn(),
    detail: jest.fn(),
    startSync: jest.fn(),
    syncStatus: jest.fn(),
    setTags: jest.fn(),
    accessibleAccounts: jest.fn(async () => [{ id: accountId }]),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: 'test-only' }),
        ThrottlerModule.forRoot([
          { name: 'zalo-personal-friend-sync', limit: 100, ttl: 60000 },
        ]),
      ],
      controllers: [ZaloFriendsController, ZaloJournalController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: { get: () => 'test-only' } },
        {
          provide: PrismaService,
          useValue: {
            user: {
              findUnique: jest.fn(async () => ({
                id: 'owner',
                username: 'owner',
                role: 'member',
                email: 'owner@example.com',
              })),
            },
          },
        },
        { provide: ZaloFriendsService, useValue: friends },
        { provide: JOURNAL_PROVIDER, useClass: UnsupportedJournalProvider },
      ],
    }).compile();
    token = module.get(JwtService).sign({ id: 'owner' });
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires authentication for all read and write surfaces', async () => {
    await request(app.getHttpServer()).get(`${base}/friends`).expect(401);
    await request(app.getHttpServer())
      .get(`${base}/friends/sync-status`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`${base}/friends/sync`)
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .patch(`${base}/friends/${accountId}/tags`)
      .send({ tags: [] })
      .expect(401);
    await request(app.getHttpServer()).get(`${base}/journal`).expect(401);
  });

  it('validates account scope, paging, search and rejects client-controlled ownership', async () => {
    for (const query of [
      'accountId=not-a-uuid',
      'page=0',
      'limit=101',
      'userId=another-owner',
    ]) {
      await request(app.getHttpServer())
        .get(`${base}/friends?${query}`)
        .auth(token, { type: 'bearer' })
        .expect(400);
    }
    await request(app.getHttpServer())
      .post(`${base}/friends/sync`)
      .auth(token, { type: 'bearer' })
      .send({ accountId: 'ALL', userId: 'other' })
      .expect(400);
    await request(app.getHttpServer())
      .get(`${base}/friends?accountId=ALL&search=%20An%20&page=2&limit=10`)
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(friends.list).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({
        accountId: 'ALL',
        search: 'An',
        page: 2,
        limit: 10,
      }),
    );
  });

  it('returns 202 for manual sync and routes sync-status before friend ID', async () => {
    friends.startSync.mockResolvedValue({
      runId: accountId,
      status: 'QUEUED',
      accountIds: [accountId],
    });
    await request(app.getHttpServer())
      .post(`${base}/friends/sync`)
      .auth(token, { type: 'bearer' })
      .send({ accountId })
      .expect(202);
    expect(friends.startSync).toHaveBeenCalledWith('owner', accountId);
    await request(app.getHttpServer())
      .get(`${base}/friends/sync-status?accountId=ALL`)
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(friends.syncStatus).toHaveBeenCalledWith('owner', 'ALL');
    expect(friends.detail).not.toHaveBeenCalled();
  });

  it('validates friend UUIDs and reuses the unique multi-tag set DTO', async () => {
    await request(app.getHttpServer())
      .get(`${base}/friends/invalid`)
      .auth(token, { type: 'bearer' })
      .expect(400);
    await request(app.getHttpServer())
      .get(`${base}/friends/${accountId}`)
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(friends.detail).toHaveBeenCalledWith('owner', accountId);
    await request(app.getHttpServer())
      .patch(`${base}/friends/${accountId}/tags`)
      .auth(token, { type: 'bearer' })
      .send({ tags: [tagId, tagId] })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`${base}/friends/${accountId}/tags`)
      .auth(token, { type: 'bearer' })
      .send({ tags: ['not-a-uuid'] })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`${base}/friends/${accountId}/tags`)
      .auth(token, { type: 'bearer' })
      .send({ tags: [tagId, secondTagId] })
      .expect(200);
    expect(friends.setTags).toHaveBeenCalledWith('owner', accountId, {
      tags: [tagId, secondTagId],
    });
  });

  it('returns UNSUPPORTED for all journal capabilities without fabricated items', async () => {
    for (const route of [
      'journal',
      'journal/users/123/posts',
      'journal/posts/456/media',
    ]) {
      const response = await request(app.getHttpServer())
        .get(`${base}/${route}?accountId=${accountId}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(response.body).toEqual({
        status: 'UNSUPPORTED',
        reason: 'NO_VERIFIED_AUTHORIZED_JOURNAL_API',
        capabilities: {
          readFeed: false,
          readUserPosts: false,
          readPostMedia: false,
        },
      });
    }
    expect(friends.accessibleAccounts).toHaveBeenCalledWith(
      'owner',
      expect.any(String),
    );
    expect(friends.startSync).not.toHaveBeenCalled();
  });
});
