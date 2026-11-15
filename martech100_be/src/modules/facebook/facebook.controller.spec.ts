import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { FacebookController } from './facebook.controller';
import { AdminPageAccessController } from './admin-page-access.controller';
import { MePagesController } from './me-pages.controller';
import { FacebookOAuthService } from './facebook-oauth.service';
import { FacebookPagePostService } from './facebook-page-post.service';
import { PageAccessService } from './page-access.service';

describe('Facebook HTTP security with main JWT strategy and global guard', () => {
  let app: INestApplication;
  let memberJwt: string;
  let adminJwt: string;
  const authorizationUrl =
    'https://www.facebook.com/v26.0/dialog/oauth?state=random-state';
  const oauth = {
    createAuthorizationUrl: jest.fn().mockResolvedValue(authorizationUrl),
    handleCallback: jest.fn().mockResolvedValue(undefined),
    handleDeniedCallback: jest.fn().mockResolvedValue(undefined),
    getConnectionStatus: jest.fn().mockResolvedValue({ connected: false }),
    listWorkspaceConnections: jest.fn().mockResolvedValue([]),
    buildResultRedirect: jest.fn(
      (status: string) =>
        `https://app.example.com/facebook?${status === 'connected' ? 'connected=true' : 'error=facebook_oauth_failed'}`,
    ),
  };
  const pageAccess = {
    getAvailablePages: jest.fn().mockResolvedValue([]),
    requestAccess: jest.fn().mockResolvedValue({ created: [], skipped: [] }),
    getMyRequests: jest.fn().mockResolvedValue([]),
    getMyApprovedPages: jest.fn().mockResolvedValue([]),
    listRequests: jest.fn().mockResolvedValue({ items: [] }),
    approve: jest.fn().mockResolvedValue({ status: 'APPROVED' }),
    reject: jest.fn().mockResolvedValue({ status: 'REJECTED' }),
  };
  const pagePosts = {
    createPost: jest.fn().mockResolvedValue({ id: 'facebook-post-a' }),
  };
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-only-secret' })],
      controllers: [
        FacebookController,
        AdminPageAccessController,
        MePagesController,
      ],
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
                email: 'test@example.com',
                role: where.id === 'admin' ? 'admin' : 'member',
              })),
            },
          },
        },
        { provide: FacebookOAuthService, useValue: oauth },
        { provide: PageAccessService, useValue: pageAccess },
        { provide: FacebookPagePostService, useValue: pagePosts },
      ],
    }).compile();
    memberJwt = moduleRef.get(JwtService).sign({ id: 'user-a' });
    adminJwt = moduleRef.get(JwtService).sign({ id: 'admin' });
    app = moduleRef.createNestApplication();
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
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('requires JWT for start and rejects invalid signatures', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/facebook/oauth/start')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/facebook/oauth/start')
      .set('Authorization', 'Bearer fake')
      .expect(401);
  });
  it('returns authorizationUrl without MARTECH JWT', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/facebook/oauth/start')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(200);
    expect(response.body).toEqual({ authorizationUrl });
    expect(JSON.stringify(response.body)).not.toContain(memberJwt);
    expect(oauth.createAuthorizationUrl).toHaveBeenCalledWith('user-a');
  });
  it('allows the callback without JWT and only redirects a safe result', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/facebook/oauth/callback')
      .query({ code: 'secret-code', state: 'secret-state' })
      .expect(302);
    expect(response.headers.location).toBe(
      'https://app.example.com/facebook?connected=true',
    );
    expect(response.headers.location).not.toMatch(/secret|token|state|code/);
  });
  it('does not leak raw Meta errors', async () => {
    oauth.handleCallback.mockRejectedValueOnce(
      new Error('access_token=secret'),
    );
    const response = await request(app.getHttpServer())
      .get('/api/v1/facebook/oauth/callback')
      .query({ code: 'secret-code', state: 'secret-state' })
      .expect(302);
    expect(response.headers.location).toBe(
      'https://app.example.com/facebook?error=facebook_oauth_failed',
    );
  });
  it('consumes state when the user denies consent', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/facebook/oauth/callback')
      .query({ error: 'access_denied', state: 'denied-state' })
      .expect(302);
    expect(oauth.handleDeniedCallback).toHaveBeenCalledWith('denied-state');
    expect(oauth.handleCallback).not.toHaveBeenCalled();
  });
  it('denies a member all admin routes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/page-access/requests')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(403);
    for (const action of ['approve', 'reject']) {
      await request(app.getHttpServer())
        .post(
          `/api/v1/admin/page-access/00000000-0000-4000-8000-000000000001/${action}`,
        )
        .set('Authorization', `Bearer ${memberJwt}`)
        .send({})
        .expect(403);
    }
    expect(pageAccess.approve).not.toHaveBeenCalled();
  });
  it('uses existing admin identity and rejects mass assignment', async () => {
    const path =
      '/api/v1/admin/page-access/00000000-0000-4000-8000-000000000001/approve';
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({ canView: true, userId: 'attacker' })
      .expect(400);
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({ canView: true })
      .expect(200);
    expect(pageAccess.approve).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      'admin',
      { canView: true },
    );
  });
  it('binds personal lists to JWT user and blocks query-based IDOR', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/facebook/page-access/my-requests?userId=user-b')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(200);
    expect(pageAccess.getMyRequests).toHaveBeenCalledWith('user-a');
    await request(app.getHttpServer())
      .get('/api/v1/me/pages')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(200);
    expect(pageAccess.getMyApprovedPages).toHaveBeenCalledWith('user-a');
  });
  it('lists the workspace-wide connections for the caller, not just their own', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/facebook/connections')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(200);
    expect(oauth.listWorkspaceConnections).toHaveBeenCalledWith('user-a');
  });
  it('binds available-pages to the caller — admin-vs-member is resolved inside the service, not from the request', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/facebook/available-pages')
      .set('Authorization', `Bearer ${memberJwt}`)
      .expect(200);
    expect(pageAccess.getAvailablePages).toHaveBeenCalledWith('user-a');
    await request(app.getHttpServer())
      .get('/api/v1/facebook/available-pages')
      .set('Authorization', `Bearer ${adminJwt}`)
      .expect(200);
    expect(pageAccess.getAvailablePages).toHaveBeenCalledWith('admin');
  });
  it('rejects duplicate and malformed Page IDs', async () => {
    for (const pageIds of [
      ['invalid'],
      [
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000001',
      ],
    ]) {
      await request(app.getHttpServer())
        .post('/api/v1/facebook/page-access/request')
        .set('Authorization', `Bearer ${memberJwt}`)
        .send({ pageIds })
        .expect(400);
    }
    expect(pageAccess.requestAccess).not.toHaveBeenCalled();
  });
  it('creates a Page post for the authenticated user with an internal Page ID', async () => {
    const path =
      '/api/v1/facebook/pages/00000000-0000-4000-8000-000000000001/posts';

    await request(app.getHttpServer())
      .post(path)
      .send({ message: 'Hello' })
      .expect(401);
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', `Bearer ${memberJwt}`)
      .send({ message: 'Hello' })
      .expect(201, { id: 'facebook-post-a' });
    expect(pagePosts.createPost).toHaveBeenCalledWith(
      'user-a',
      '00000000-0000-4000-8000-000000000001',
      'Hello',
      undefined,
    );
  });
});
