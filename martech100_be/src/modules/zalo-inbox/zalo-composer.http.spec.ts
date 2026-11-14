import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { ZALO_PERSONAL_CONNECTOR } from '../zalo-personal/zalo-personal.connector';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import { ZaloComposerController } from './zalo-composer.controller';
import { ZaloComposerService } from './zalo-composer.service';
import { ZaloFileService } from './zalo-file.service';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const conv = '00000000-0000-4000-8000-000000000003';
const message = '00000000-0000-4000-8000-000000000004';
const requestId = '00000000-0000-4000-8000-000000000005';

describe('Zalo composer HTTP contracts, real JWT guard and fake provider', () => {
  let app: INestApplication, token: string, otherToken: string;
  const provider = {
    sendContactCard: jest.fn().mockResolvedValue({ messageId: 'confirmed' }),
  };
  const sync = {
    sendMessage: jest.fn().mockResolvedValue({ messageId: 'confirmed' }),
  };
  const prisma = {
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        [owner, other].includes(where.id)
          ? {
              id: where.id,
              username: 'fixture',
              email: 'fixture@example.invalid',
              role: 'ADMIN',
            }
          : null,
      ),
    },
    zaloConversation: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: { id: string; account: { userId: string } };
        }) =>
          where.id === conv && where.account.userId === owner
            ? {
                accountId: 'nick',
                threadId: 'peer',
                threadType: 'USER',
                account: { status: 'CONNECTED', connectionId: 'session' },
              }
            : null,
      ),
    },
    zaloMessage: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: { id: string; conversation: { account: { userId: string } } };
        }) =>
          where.id === message && where.conversation.account.userId === owner
            ? {
                attachment: {
                  href: 'https://fixture.invalid/file',
                  title: 'Hóa đơn.pdf',
                  size: 42,
                },
              }
            : null,
      ),
    },
    zaloInboxAction: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret: 'isolated-test-secret' }),
      ],
      controllers: [ZaloComposerController],
      providers: [
        ZaloComposerService,
        ZaloFileService,
        ZaloInboxActionsService,
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        {
          provide: ConfigService,
          useValue: { get: () => 'isolated-test-secret' },
        },
        { provide: PrismaService, useValue: prisma },
        { provide: ZaloInboxSyncService, useValue: sync },
        { provide: ZALO_PERSONAL_CONNECTOR, useValue: provider },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    token = await module.get(JwtService).signAsync({ id: owner });
    otherToken = await module.get(JwtService).signAsync({ id: other });
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });
  const route = (suffix: string) => `/api/v1/inbox/zalo/${suffix}`;

  it('rejects anonymous calls and forged owner fields before sending', async () => {
    await request(app.getHttpServer())
      .post(route(`conversations/${conv}/contact-card`))
      .send({ requestId, contactUserId: '123' })
      .expect(401);
    await request(app.getHttpServer())
      .post(route(`conversations/${conv}/contact-card`))
      .auth(token, { type: 'bearer' })
      .send({ requestId, contactUserId: '123', ownerId: other })
      .expect(400);
    expect(provider.sendContactCard).not.toHaveBeenCalled();
  });
  it('isolates private accounts and attachments across JWT owners, including admins', async () => {
    await request(app.getHttpServer())
      .post(route(`conversations/${conv}/contact-card`))
      .auth(otherToken, { type: 'bearer' })
      .send({ requestId, contactUserId: '123' })
      .expect(404);
    await request(app.getHttpServer())
      .get(route(`messages/${message}/file-metadata`))
      .auth(otherToken, { type: 'bearer' })
      .expect(404);
    await request(app.getHttpServer())
      .get(route(`messages/${message}/file`))
      .auth(otherToken, { type: 'bearer' })
      .expect(404);
    expect(provider.sendContactCard).not.toHaveBeenCalled();
  });
  it('returns confirmed native send results and validates style ranges and types', async () => {
    const sent = await request(app.getHttpServer())
      .post(route(`conversations/${conv}/contact-card`))
      .auth(token, { type: 'bearer' })
      .send({ requestId, contactUserId: '123' })
      .expect(200);
    expect(sent.body).toMatchObject({
      sent: true,
      messageId: 'confirmed',
      syncStatus: 'LISTENER_PENDING',
    });
    const rich = route(`conversations/${conv}/rich-text`);
    await request(app.getHttpServer())
      .post(rich)
      .auth(token, { type: 'bearer' })
      .send({
        requestId,
        message: 'Xin chào',
        styles: [{ start: 0, len: 3, st: 'b' }],
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(rich)
      .auth(token, { type: 'bearer' })
      .send({
        requestId,
        message: 'a',
        styles: [{ start: 0, len: 10, st: 'b' }],
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(rich)
      .auth(token, { type: 'bearer' })
      .send({
        requestId,
        message: 'a',
        styles: [{ start: 0, len: 1, st: 'html' }],
      })
      .expect(400);
    expect(sync.sendMessage).toHaveBeenCalledTimes(1);
  });
  it('returns owner-checked metadata without exposing CDN URLs', async () => {
    const response = await request(app.getHttpServer())
      .get(route(`messages/${message}/file-metadata`))
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(response.body).toMatchObject({ filename: 'Hóa đơn.pdf', size: 42 });
    expect(JSON.stringify(response.body)).not.toContain('fixture.invalid');
  });
});
