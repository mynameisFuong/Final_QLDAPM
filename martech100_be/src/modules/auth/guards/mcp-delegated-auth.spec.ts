import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { McpScope } from '../../../common/decorators/mcp-scope.decorator';
import { PrismaService } from '../../../prisma/prisma.service';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
import { UsersController } from '../../users/users.controller';
import { UsersService } from '../../users/users.service';

@Controller()
class ProbeController {
  @McpScope('reports:read')
  @Get('report')
  report() {
    return { ok: true };
  }

  @Get('web')
  web() {
    return { ok: true };
  }
}

describe('delegated BE authentication', () => {
  const secret = 'fixture-delegated-secret-with-32-bytes';
  const webSecret = 'fixture-web-key';
  const issuer = 'https://issuer.example.test';
  const jwt = new JwtService();
  let app: INestApplication;
  const membership = jest.fn();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController, UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: {
            findOne: async (id: string) => ({
              id,
              username: 'fixture',
              role: 'member',
            }),
          },
        },
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        {
          provide: ConfigService,
          // Isolate fixture credentials from .env loaded by imported modules.
          useValue: {
            get: (key: string) =>
              (
                ({
                  'jwt.secret': webSecret,
                  MCP_DELEGATED_JWT_SECRET: secret,
                  MCP_DELEGATED_JWT_ISSUER: issuer,
                }) as Record<string, string>
              )[key],
          },
        },
        {
          provide: PrismaService,
          useValue: {
            user: { findUnique: async () => ({ id: 'actor', role: 'member' }) },
            organizationMember: { findUnique: membership },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  it('allows whoami only with account:read while preserving web login and rejecting other-user access', async () => {
    const token = (scope: string) =>
      jwt.sign(
        { sub: 'actor', aud: 'martech-api', iss: issuer, scope },
        { secret, expiresIn: 60 },
      );
    const read = (path: string, bearer: string) =>
      request(app.getHttpServer())
        .get(path)
        .set('Authorization', 'Bearer ' + bearer)
        .set('X-MCP-Via', 'mcp');
    const result = await read('/users/me', token('account:read')).expect(200);
    expect(result.body).toEqual({
      id: 'actor',
      username: 'fixture',
      role: 'member',
    });
    await read('/users/me', token('messages:read')).expect(403);
    await read('/users/another-user', token('account:read')).expect(403);
    await read('/users', token('account:read')).expect(403);
    await request(app.getHttpServer()).get('/users/me').expect(401);
    const web = jwt.sign({ id: 'actor' }, { secret: webSecret, expiresIn: 60 });
    await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', 'Bearer ' + web)
      .expect(200);
    await read('/users/me', web).expect(403);
  });

  it('enforces issuer, route scope, signed org and current membership while preserving web access', async () => {
    membership.mockResolvedValue({ id: 'membership' });
    const token = (scope = 'reports:read', signingSecret = secret) =>
      jwt.sign(
        {
          sub: 'actor',
          aud: 'martech-api',
          iss: issuer,
          org_id: 'org-a',
          scope,
        },
        { secret: signingSecret, expiresIn: 60 },
      );
    const report = (bearer: string, org = 'org-a') =>
      request(app.getHttpServer())
        .get('/report')
        .set('Authorization', 'Bearer ' + bearer)
        .set('X-MCP-Via', 'mcp')
        .set('X-MCP-Org-Id', org);
    await report(token()).expect(200);
    await report(token(), 'org-b').expect(403);
    await report(token('contacts:read')).expect(403);
    await report(token('reports:read', webSecret)).expect(401);
    await request(app.getHttpServer())
      .get('/web')
      .set('Authorization', 'Bearer ' + token())
      .set('X-MCP-Org-Id', 'org-a')
      .expect(403);
    const webToken = jwt.sign(
      { id: 'actor' },
      { secret: webSecret, expiresIn: 60 },
    );
    await report(webToken).expect(403);
    await request(app.getHttpServer())
      .get('/report')
      .set('Authorization', 'Bearer ' + webToken)
      .expect(200);
    membership.mockResolvedValue(null);
    await report(token()).expect(401);
  });
});
