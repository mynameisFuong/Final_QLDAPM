import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { PrismaService } from '../../prisma/prisma.service';
import request from 'supertest';
import { ZaloGroupManagementController } from './zalo-group-management.controller';
import { ZaloGroupManagementService } from './zalo-group-management.service';
import { ZaloGroupMembersService } from '../zalo-personal/zalo-group-members.service';

describe('group HTTP contract (mock services only)', () => {
  let app: INestApplication;
  let jwt: string;
  const id = '00000000-0000-4000-8000-000000000001';
  const requestId = '00000000-0000-4000-8000-000000000002';
  const groups = {
    candidates: jest.fn().mockResolvedValue({ items: [] }),
    create: jest.fn().mockResolvedValue({ confirmed: true }),
    changeMembers: jest.fn().mockResolvedValue({ confirmed: true }),
    rename: jest.fn().mockResolvedValue({ confirmed: true }),
    avatar: jest.fn().mockResolvedValue({ confirmed: true }),
  };
  const members = { listMembers: jest.fn().mockResolvedValue({ members: [] }) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'group-contract-test-only' })],
      controllers: [ZaloGroupManagementController],
      providers: [
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        {
          provide: ConfigService,
          useValue: { get: () => 'group-contract-test-only' },
        },
        {
          provide: PrismaService,
          useValue: {
            user: {
              findUnique: jest.fn(({ where }: { where: { id: string } }) =>
                where.id === 'owner'
                  ? {
                      id: 'owner',
                      username: 'owner',
                      email: 'owner@example.test',
                      role: 'member',
                    }
                  : null,
              ),
            },
          },
        },
        { provide: ZaloGroupManagementService, useValue: groups },
        { provide: ZaloGroupMembersService, useValue: members },
      ],
    }).compile();
    jwt = module.get(JwtService).sign({ id: 'owner' });
    app = module.createNestApplication();
    // Isolated test app; Supertest uses an ephemeral port, never port 4000.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => jest.clearAllMocks());

  it('rejects missing JWT before attempting real group creation', async () => {
    await request(app.getHttpServer())
      .post('/inbox/zalo/groups')
      .send({})
      .expect(401);
    expect(groups.create).not.toHaveBeenCalled();
  });

  it('routes candidates, group info and creation with transformed DTOs', async () => {
    await request(app.getHttpServer())
      .get('/inbox/zalo/groups/member-candidates')
      .set('Authorization', `Bearer ${jwt}`)
      .query({ sourceAccountId: id, q: '  An  ', page: '2', limit: '5' })
      .expect(200);
    expect(groups.candidates).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ q: 'An', page: 2, limit: 5 }),
    );
    await request(app.getHttpServer())
      .get(`/inbox/zalo/groups/${id}`)
      .set('Authorization', `Bearer ${jwt}`)
      .expect(200);
    expect(members.listMembers).toHaveBeenCalledWith('owner', id);
    await request(app.getHttpServer())
      .post('/inbox/zalo/groups')
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        requestId,
        confirm: true,
        sourceAccountId: id,
        name: ' Name ',
        memberIds: ['123'],
      })
      .expect(200);
    expect(groups.create).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ name: 'Name' }),
    );
  });

  it.each([
    ['members', 'ADD'],
    ['members/remove', 'REMOVE'],
    ['admins', 'GRANT_ADMIN'],
    ['admins/remove', 'REVOKE_ADMIN'],
  ])('routes %s with owner and conversation UUID', async (path, action) => {
    await request(app.getHttpServer())
      .post(`/inbox/zalo/groups/${id}/${path}`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ requestId, confirm: true, memberIds: ['123'] })
      .expect(200);
    expect(groups.changeMembers).toHaveBeenCalledWith(
      'owner',
      id,
      expect.objectContaining({ requestId, memberIds: ['123'] }),
      action,
    );
  });

  it('routes rename and multipart avatar confirmation', async () => {
    await request(app.getHttpServer())
      .patch(`/inbox/zalo/groups/${id}/name`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ requestId, confirm: true, name: ' Name ' })
      .expect(200);
    expect(groups.rename).toHaveBeenCalledWith(
      'owner',
      id,
      expect.objectContaining({ name: 'Name' }),
    );
    await request(app.getHttpServer())
      .post(`/inbox/zalo/groups/${id}/avatar`)
      .set('Authorization', `Bearer ${jwt}`)
      .field('requestId', requestId)
      .field('confirm', 'true')
      .attach('file', Buffer.from('mock jpeg'), {
        filename: 'avatar.jpg',
        contentType: 'image/jpeg',
      })
      .expect(200);
    expect(groups.avatar).toHaveBeenCalledWith(
      'owner',
      id,
      requestId,
      expect.objectContaining({
        originalname: 'avatar.jpg',
        mimetype: 'image/jpeg',
      }),
    );
  });

  it.each([
    { confirm: false },
    { confirm: 'true' },
    { memberIds: [] },
    { memberIds: ['1', '1'] },
    { memberIds: ['not-numeric'] },
    { memberIds: Array.from({ length: 51 }, (_, i) => String(i)) },
    { requestId: 'invalid' },
    { extra: true },
  ])(
    'rejects invalid mutation DTO %j before invoking service',
    async (invalid) => {
      await request(app.getHttpServer())
        .post(`/inbox/zalo/groups/${id}/members`)
        .set('Authorization', `Bearer ${jwt}`)
        .send({ requestId, confirm: true, memberIds: ['123'], ...invalid })
        .expect(400);
      expect(groups.changeMembers).not.toHaveBeenCalled();
    },
  );

  it('rejects invalid conversation UUID, empty name and false multipart confirmation', async () => {
    await request(app.getHttpServer())
      .get('/inbox/zalo/groups/bad-id')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/inbox/zalo/groups/${id}/name`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ requestId, confirm: true, name: '  ' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/inbox/zalo/groups/${id}/avatar`)
      .set('Authorization', `Bearer ${jwt}`)
      .field('requestId', requestId)
      .field('confirm', 'false')
      .expect(400);
    expect(groups.rename).not.toHaveBeenCalled();
    expect(groups.avatar).not.toHaveBeenCalled();
    expect(members.listMembers).not.toHaveBeenCalled();
  });

  it('rejects extra multipart fields and additional files', async () => {
    await request(app.getHttpServer())
      .post(`/inbox/zalo/groups/${id}/avatar`)
      .set('Authorization', `Bearer ${jwt}`)
      .field('requestId', requestId)
      .field('confirm', 'true')
      .field('extra', 'value')
      .attach('file', Buffer.from('mock'), 'avatar.jpg')
      .expect(400);
    await request(app.getHttpServer())
      .post(`/inbox/zalo/groups/${id}/avatar`)
      .set('Authorization', `Bearer ${jwt}`)
      .field('requestId', requestId)
      .field('confirm', 'true')
      .attach('file', Buffer.from('mock'), 'avatar.jpg')
      .attach('file', Buffer.from('mock'), 'avatar2.jpg')
      .expect(400);
    expect(groups.avatar).not.toHaveBeenCalled();
  });
});
