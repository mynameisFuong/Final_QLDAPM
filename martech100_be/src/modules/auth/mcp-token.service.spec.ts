import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { McpTokenService } from './mcp-token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { mcpOperations } from './mcp-operations';

describe('production MCP token consent, introspection and exchange (MOCK database)', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const clientSecret = 'fixture-client-secret-at-least-32-bytes';
  const secret = 'fixture-delegation-secret-at-least-32-bytes';
  const issuer = 'https://api.example.test/api/v1/auth/mcp';
  const resource = 'https://api.example.test/mcp';
  const jwt = new JwtService();
  const authorization =
    'Basic ' + Buffer.from('martech-mcp:' + clientSecret).toString('base64');
  const configValues: Record<string, string> = {
    MCP_RESOURCE: resource,
    MCP_DELEGATED_JWT_ISSUER: issuer,
    MCP_DELEGATED_JWT_SECRET: secret,
    MCP_CLIENT_ID: 'martech-mcp',
    MCP_CLIENT_SECRET: clientSecret,
    'jwt.secret': 'web-fixture-secret',
  };
  // Never read the developer's .env secrets or demo issuer in fixture tests.
  const config = { get: (key: string) => configValues[key] } as ConfigService;
  let stored: any;
  let member: any;
  let user: any;
  let service: McpTokenService;
  const prisma = {
    mcpAccessToken: {
      create: jest.fn(
        async ({ data }) =>
          (stored = {
            ...data,
            id: '33333333-3333-4333-8333-333333333333',
            revokedAt: null,
          }),
      ),
      findUnique: jest.fn(async ({ where }) =>
        stored?.tokenHash === where.tokenHash ? stored : null,
      ),
      updateMany: jest.fn(async ({ where, data }) => {
        if (stored?.id === where.id && stored?.userId === where.userId)
          Object.assign(stored, data);
        return { count: 1 };
      }),
    },
    user: { findUnique: jest.fn(async () => user) },
    organizationMember: { findUnique: jest.fn(async () => member) },
  };
  const consent = {
    orgId,
    scopes: ['messages:read'],
    expiresInDays: 1,
    password: 'fixture-password',
  };
  const form = (token: string, extra = {}) => ({
    operation_id: 'listUnifiedConversations',
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
    subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    subject_token: token,
    audience: 'martech-api',
    actor_user_id: userId,
    actor_client_id: 'codex',
    actor_credential_id: stored.id,
    org_id: orgId,
    scope: 'messages:read',
    ...extra,
  });
  beforeEach(async () => {
    stored = undefined;
    member = { id: 'membership', role: 'ADMIN' };
    user = { id: userId, passwordHash: await bcrypt.hash(consent.password, 4) };
    service = new McpTokenService(
      prisma as unknown as PrismaService,
      config,
      jwt,
    );
  });

  it('stores only a hash, binds org/scopes/expiry, and exchanges for a distinct signed short-lived BE token', async () => {
    const issued = await service.create(userId, consent);
    expect(issued.access_token).toMatch(/^mcp_pat_[a-f0-9]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(issued.access_token);
    const active = await service.introspect(authorization, {
      token: issued.access_token,
      resource,
    });
    expect(active).toMatchObject({
      active: true,
      sub: userId,
      org_ids: [orgId],
      scope: 'messages:read',
      aud: resource,
    });
    const exchanged = await service.exchange(
      authorization,
      form(issued.access_token),
    );
    expect(exchanged.access_token).not.toBe(issued.access_token);
    const claims = jwt.verify(exchanged.access_token, {
      secret,
      issuer,
      audience: 'martech-api',
    });
    expect(claims).toMatchObject({
      sub: userId,
      org_id: orgId,
      scope: 'messages:read',
    });
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(60);
  });

  it('rejects wrong password and organizations outside current membership', async () => {
    await expect(
      service.create(userId, { ...consent, password: 'wrong' }),
    ).rejects.toThrow();
    member = null;
    await expect(service.create(userId, consent)).rejects.toThrow();
    expect(stored).toBeUndefined();
  });

  it('limits member consent for writes/PII and rechecks role downgrade', async () => {
    member.role = 'MEMBER';
    for (const scope of ['messages:write', 'contacts:pii'])
      await expect(
        service.create(userId, { ...consent, scopes: [scope] }),
      ).rejects.toThrow();
    member.role = 'ADMIN';
    const issued = await service.create(userId, {
      ...consent,
      scopes: ['contacts:pii'],
    });
    member.role = 'MEMBER';
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource,
      }),
    ).toEqual({ active: false });
  });

  it('rejects client authentication failures, invalid tokens and wrong resources', async () => {
    const issued = await service.create(userId, consent);
    for (const auth of [
      undefined,
      'Bearer x',
      'Basic ' + Buffer.from('martech-mcp:wrong').toString('base64'),
      'Basic JTo=',
    ])
      await expect(
        service.introspect(auth, { token: issued.access_token, resource }),
      ).rejects.toThrow();
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource: resource + '/other',
      }),
    ).toEqual({ active: false });
    expect(
      await service.introspect(authorization, {
        token: 'mcp_pat_' + 'a'.repeat(64),
        resource,
      }),
    ).toEqual({ active: false });
  });

  it('rejects scope escalation, cross-org, actor mismatch, bad grant and implicit org', async () => {
    const issued = await service.create(userId, consent);
    for (const extra of [
      { scope: 'messages:write' },
      { org_id: 'other' },
      { actor_user_id: 'other' },
      { actor_client_id: 'other' },
      { actor_credential_id: 'other' },
      { grant_type: 'password' },
      { audience: resource },
      { subject_token_type: 'bad' },
    ])
      await expect(
        service.exchange(authorization, form(issued.access_token, extra)),
      ).rejects.toThrow();
    const noOrg = form(issued.access_token);
    delete (noOrg as any).org_id;
    await expect(service.exchange(authorization, noOrg)).rejects.toThrow();
  });

  it('advertises only implemented operations and denies unregistered operation IDs', async () => {
    const issued = await service.create(userId, consent);
    const info = await service.introspect(authorization, {
      token: issued.access_token,
      resource,
    });
    expect(info.operations).toEqual(
      Object.keys(mcpOperations).filter(
        (id) => mcpOperations[id].scope === 'messages:read',
      ),
    );
    expect(info.organization_required_operations).toEqual(info.operations);
    for (const operation_id of [
      'searchZaloGlobal',
      'getCurrentUser',
      '__proto__',
      'unknown',
    ])
      await expect(
        service.exchange(
          authorization,
          form(issued.access_token, { operation_id }),
        ),
      ).rejects.toThrow();
  });

  it('checks every supported operation scope and organization at the real exchange boundary', async () => {
    const issued = await service.create(userId, {
      ...consent,
      scopes: [
        ...new Set(Object.values(mcpOperations).map((op) => op.scope)),
        'contacts:pii',
      ],
    });
    for (const [operation_id, operation] of Object.entries(mcpOperations)) {
      const body = form(issued.access_token, {
        operation_id,
        scope: operation.scope,
      });
      const result = await service.exchange(authorization, body);
      expect(jwt.verify(result.access_token, { secret }).scope).toBe(
        operation.scope,
      );
      await expect(
        service.exchange(authorization, {
          ...body,
          scope: operation.scope + ' admin:all',
        }),
      ).rejects.toThrow();
      if (operation.organization) {
        const missingOrg = { ...body };
        delete (missingOrg as any).org_id;
        await expect(
          service.exchange(authorization, missingOrg),
        ).rejects.toThrow();
      }
    }
    const pii = await service.exchange(
      authorization,
      form(issued.access_token, {
        operation_id: 'getCurrentUser',
        scope: 'account:read contacts:pii',
        org_id: undefined,
      }),
    );
    expect(jwt.verify(pii.access_token, { secret }).scope).toBe(
      'account:read contacts:pii',
    );
  });

  it('supports account-only exchange without synthesizing an organization', async () => {
    const issued = await service.create(userId, {
      ...consent,
      scopes: ['account:read'],
    });
    const body = form(issued.access_token, {
      scope: 'account:read',
      operation_id: 'getCurrentUser',
    });
    delete (body as any).org_id;
    const result = await service.exchange(authorization, body);
    expect(jwt.verify(result.access_token, { secret }).org_id).toBeUndefined();
  });

  it('allows only the owner to revoke; expired/revoked/deleted-user/removed-member tokens fail closed', async () => {
    const issued = await service.create(userId, consent);
    await service.revoke('other', issued.id);
    expect(
      (
        await service.introspect(authorization, {
          token: issued.access_token,
          resource,
        })
      ).active,
    ).toBe(true);
    await service.revoke(userId, issued.id);
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource,
      }),
    ).toEqual({ active: false });
    await expect(
      service.exchange(authorization, form(issued.access_token)),
    ).rejects.toThrow();
    stored.revokedAt = null;
    stored.expiresAt = new Date(0);
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource,
      }),
    ).toEqual({ active: false });
    stored.expiresAt = new Date(Date.now() + 60000);
    member = null;
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource,
      }),
    ).toEqual({ active: false });
    member = { role: 'ADMIN' };
    user = null;
    expect(
      await service.introspect(authorization, {
        token: issued.access_token,
        resource,
      }),
    ).toEqual({ active: false });
  });

  it('fails closed if production secrets are missing or reuse web/client signing secrets', async () => {
    for (const patch of [
      { MCP_CLIENT_SECRET: '' },
      { MCP_DELEGATED_JWT_SECRET: clientSecret },
      { MCP_RESOURCE: 'http://example.test/mcp' },
    ]) {
      const serviceWithBadConfig = new McpTokenService(
        prisma as unknown as PrismaService,
        {
          get: (key: string) =>
            (
              ({ ...configValues, ...patch }) as Record<
                string,
                string | undefined
              >
            )[key],
        } as ConfigService,
        jwt,
      );
      await expect(
        serviceWithBadConfig.create(userId, consent),
      ).rejects.toThrow();
    }
  });

  it('serves real HTTP form endpoints, validates consent DTOs and denies delegated issuance', async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: ConfigService, useValue: config },
        { provide: PrismaService, useValue: prisma },
        { provide: AuthService, useValue: {} },
        { provide: McpTokenService, useValue: service },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    try {
      const http = request(app.getHttpServer());
      const web = jwt.sign(
        { id: userId },
        { secret: 'web-fixture-secret', expiresIn: 60 },
      );
      await http.post('/auth/mcp-tokens').send(consent).expect(401);
      for (const patch of [
        { scopes: ['admin:all'] },
        { expiresInDays: 31 },
        { expiresInDays: 0 },
        { orgId: 'invalid' },
        { extra: 'not allowed' },
      ])
        await http
          .post('/auth/mcp-tokens')
          .set('Authorization', 'Bearer ' + web)
          .send({ ...consent, ...patch })
          .expect(400);
      const issued = await http
        .post('/auth/mcp-tokens')
        .set('Authorization', 'Bearer ' + web)
        .send(consent)
        .expect(200);
      await http
        .post('/auth/mcp/introspect')
        .type('form')
        .send({ token: issued.body.access_token, resource })
        .expect(401);
      const active = await http
        .post('/auth/mcp/introspect')
        .set('Authorization', authorization)
        .type('form')
        .send({ token: issued.body.access_token, resource })
        .expect(200);
      expect(active.body.active).toBe(true);
      const exchanged = await http
        .post('/auth/mcp/exchange')
        .set('Authorization', authorization)
        .type('form')
        .send(form(issued.body.access_token))
        .expect(200);
      await http
        .post('/auth/mcp-tokens')
        .set('Authorization', 'Bearer ' + exchanged.body.access_token)
        .set('X-MCP-Org-Id', orgId)
        .send(consent)
        .expect(403);
      await http
        .post('/auth/mcp-tokens/revoke')
        .set('Authorization', 'Bearer ' + web)
        .send({ id: issued.body.id })
        .expect(200);
      const inactive = await http
        .post('/auth/mcp/introspect')
        .set('Authorization', authorization)
        .type('form')
        .send({ token: issued.body.access_token, resource })
        .expect(200);
      expect(inactive.body).toEqual({ active: false });
    } finally {
      await app.close();
    }
  });
});
