import {
  INestApplication,
  NotImplementedException,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { ZaloPersonalController } from './zalo-personal.controller';
import { ZaloPersonalService } from './zalo-personal.service';

describe('Zalo Personal HTTP contract', () => {
  let app: INestApplication;
  let userAJwt: string;
  const zaloPersonal = {
    getConnectionStatus: jest.fn(),
    searchContactByPhone: jest.fn(),
    getContactProfile: jest.fn(),
    sendFriendRequest: jest.fn(),
    connect: jest.fn(),
    disconnect: jest.fn(),
    reconnectAccount: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ secret: 'test-only-secret' }),
        ThrottlerModule.forRoot([
          {
            name: 'zalo-personal-friend-sync',
            ttl: 60_000,
            limit: 1,
          },
          { name: 'zalo-personal-connect', ttl: 60_000, limit: 100 },
          { name: 'zalo-personal-search', ttl: 60_000, limit: 100 },
          { name: 'zalo-personal-profile', ttl: 60_000, limit: 4 },
          {
            name: 'zalo-personal-friend-request',
            ttl: 60_000,
            limit: 1,
          },
        ]),
      ],
      controllers: [ZaloPersonalController],
      providers: [
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: ConfigService, useValue: { get: () => 'test-only-secret' } },
        {
          provide: PrismaService,
          useValue: {
            user: {
              findUnique: jest.fn(({ where }: { where: { id: string } }) => ({
                id: where.id,
                username: where.id,
                email: `${where.id}@example.com`,
                role: 'member',
              })),
            },
          },
        },
        { provide: ZaloPersonalService, useValue: zaloPersonal },
      ],
    }).compile();

    userAJwt = moduleRef.get(JwtService).sign({ id: 'user-a' });
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('requires JWT', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/integrations/zalo-personal')
      .expect(401);
  });

  it('returns the disconnected response', async () => {
    zaloPersonal.getConnectionStatus.mockResolvedValue({
      connected: false,
      status: 'disconnected',
    });

    await request(app.getHttpServer())
      .get('/api/v1/integrations/zalo-personal')
      .set('Authorization', `Bearer ${userAJwt}`)
      .expect(200, { connected: false, status: 'disconnected' });
    expect(zaloPersonal.getConnectionStatus).toHaveBeenCalledWith('user-a');
  });

  it('returns only the connected public profile', async () => {
    zaloPersonal.getConnectionStatus.mockResolvedValue({
      connected: true,
      status: 'connected',
      displayName: 'Zalo User',
      avatarUrl: 'https://example.com/avatar.jpg',
      externalUserId: 'zalo-123',
    });

    const response = await request(app.getHttpServer())
      .get('/api/v1/integrations/zalo-personal')
      .set('Authorization', `Bearer ${userAJwt}`)
      .expect(200);

    expect(response.body).toEqual({
      connected: true,
      status: 'connected',
      displayName: 'Zalo User',
      avatarUrl: 'https://example.com/avatar.jpg',
      externalUserId: 'zalo-123',
    });
    expect(response.text).not.toMatch(
      /token|cookie|session|credential|secret/i,
    );
  });

  it('returns a safe 501 when no real connector is configured', async () => {
    zaloPersonal.connect.mockRejectedValue(
      new NotImplementedException('Zalo Personal connector is not configured'),
    );

    const response = await request(app.getHttpServer())
      .post('/api/v1/integrations/zalo-personal/connect')
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({})
      .expect(501);

    expect(response.body.message).toBe(
      'Zalo Personal connector is not configured',
    );
    expect(response.text).not.toMatch(/authorizationUrl|access.token|cookie/i);
    expect(zaloPersonal.connect).toHaveBeenCalledWith('user-a');
  });

  it('returns a QR challenge without exposing session credentials', async () => {
    zaloPersonal.connect.mockResolvedValue({
      connectionId: '11111111-1111-4111-8111-111111111111',
      status: 'waiting_for_qr_scan',
      qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
      expiresAt: '2026-10-02T12:01:40.000Z',
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/integrations/zalo-personal/connect')
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({})
      .expect(200);

    expect(response.body).toEqual({
      connectionId: '11111111-1111-4111-8111-111111111111',
      status: 'waiting_for_qr_scan',
      qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
      expiresAt: '2026-10-02T12:01:40.000Z',
    });
    expect(response.text).not.toMatch(/cookie|imei|userAgent|credential/i);
  });

  it("searches through the authenticated user's selected account", async () => {
    zaloPersonal.searchContactByPhone.mockResolvedValue({
      userId: '123456789',
      displayName: 'Zalo User',
      avatar: 'https://example.com/avatar.jpg',
      phone: '+84867184252',
      friendshipStatus: 'NONE',
    });

    await request(app.getHttpServer())
      .post(
        '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/contacts/search',
      )
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({ phone: '0867184252' })
      .expect(200, {
        userId: '123456789',
        displayName: 'Zalo User',
        avatar: 'https://example.com/avatar.jpg',
        phone: '+84867184252',
        friendshipStatus: 'NONE',
      });

    expect(zaloPersonal.searchContactByPhone).toHaveBeenCalledWith(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      '0867184252',
    );
  });

  it('rejects non-string phone input before calling Zalo', async () => {
    await request(app.getHttpServer())
      .post(
        '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/contacts/search',
      )
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({ phone: 867184252 })
      .expect(400);

    expect(zaloPersonal.searchContactByPhone).not.toHaveBeenCalled();
  });

  it('reads a profile through the selected owned account', async () => {
    zaloPersonal.getContactProfile.mockResolvedValue({
      userId: '123456789',
      displayName: 'Zalo User',
      friendshipStatus: 'FRIEND',
    });

    for (let index = 0; index < 30; index++) {
      await request(app.getHttpServer())
        .get(
          '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/contacts/123456789/profile',
        )
        .set('Authorization', `Bearer ${userAJwt}`)
        .expect(200);
    }

    expect(zaloPersonal.getContactProfile).toHaveBeenCalledTimes(30);
    expect(zaloPersonal.getContactProfile).toHaveBeenLastCalledWith(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      '123456789',
    );

    const limited = await request(app.getHttpServer())
      .get(
        '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/contacts/123456789/profile',
      )
      .set('Authorization', `Bearer ${userAJwt}`)
      .expect(429);
    expect(limited.body.message).toBe(
      'Bạn thao tác quá nhanh. Vui lòng thử lại sau.',
    );
    expect(JSON.stringify(limited.body)).not.toContain('ThrottleException');
  });

  it('sends a friend request only through its explicit action endpoint', async () => {
    zaloPersonal.sendFriendRequest.mockResolvedValue({
      sent: true,
      userId: '123456789',
    });

    await request(app.getHttpServer())
      .post(
        '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/contacts/123456789/friend-request',
      )
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({ message: 'Xin chào' })
      .expect(200, { sent: true, userId: '123456789' });

    expect(zaloPersonal.sendFriendRequest).toHaveBeenCalledWith(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      '123456789',
      'Xin chào',
    );
    expect(zaloPersonal.searchContactByPhone).not.toHaveBeenCalled();
  });

  it('rejects client-controlled connection fields', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/integrations/zalo-personal/connect')
      .set('Authorization', `Bearer ${userAJwt}`)
      .send({ userId: 'user-b', credential: 'attacker-secret' })
      .expect(400);

    expect(zaloPersonal.connect).not.toHaveBeenCalled();
  });

  it('disconnects only the authenticated user and is safe from query IDOR', async () => {
    zaloPersonal.disconnect.mockResolvedValue({
      connected: false,
      status: 'disconnected',
    });

    await request(app.getHttpServer())
      .delete('/api/v1/integrations/zalo-personal?userId=user-b')
      .set('Authorization', `Bearer ${userAJwt}`)
      .expect(200, { connected: false, status: 'disconnected' });

    expect(zaloPersonal.disconnect).toHaveBeenCalledWith('user-a');
    expect(zaloPersonal.disconnect).not.toHaveBeenCalledWith('user-b');
  });

  it("reconnects only the authenticated user's own account", async () => {
    zaloPersonal.reconnectAccount.mockResolvedValue({
      accountId: 'account-1',
      connected: true,
      status: 'connected',
      displayName: 'Zalo User',
      avatarUrl: null,
      externalUserId: 'zalo-123',
      connectedAt: '2026-10-02T12:00:00.000Z',
      lastSeenAt: '2026-10-02T12:00:00.000Z',
      lastSyncedAt: null,
    });

    await request(app.getHttpServer())
      .post(
        '/api/v1/integrations/zalo-personal/accounts/11111111-1111-4111-8111-111111111111/reconnect',
      )
      .set('Authorization', `Bearer ${userAJwt}`)
      .expect(200);

    expect(zaloPersonal.reconnectAccount).toHaveBeenCalledWith(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
    );
  });
});
