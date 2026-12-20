import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { URL } from 'url';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateMcpTokenDto, mcpTokenScopes } from './dto/mcp-token.dto';
import { mcpOperations } from './mcp-operations';

const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const equal = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const tokenPattern = /^mcp_pat_[a-f0-9]{64}$/;
const tokenType = 'urn:ietf:params:oauth:token-type:access_token';

@Injectable()
export class McpTokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
  ) {}

  private settings() {
    const resource = this.config.get<string>('MCP_RESOURCE');
    const issuer = this.config.get<string>('MCP_DELEGATED_JWT_ISSUER');
    const secret = this.config.get<string>('MCP_DELEGATED_JWT_SECRET');
    const clientId = this.config.get<string>('MCP_CLIENT_ID');
    const clientSecret = this.config.get<string>('MCP_CLIENT_SECRET');
    if (
      !resource ||
      !issuer ||
      !secret ||
      secret.length < 32 ||
      !clientId ||
      !clientSecret ||
      clientSecret.length < 32 ||
      secret === clientSecret ||
      secret === this.config.get<string>('jwt.secret') ||
      clientSecret === this.config.get<string>('jwt.secret')
    )
      throw new ServiceUnavailableException();
    for (const value of [resource, issuer]) {
      try {
        const url = new URL(value);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.hash
        )
          throw new Error();
      } catch (error) {
        throw new ServiceUnavailableException(undefined, { cause: error });
      }
    }
    return { resource, issuer, secret, clientId, clientSecret };
  }

  private client(authorization?: string) {
    const settings = this.settings();
    const match = /^Basic ([A-Za-z0-9+/=]+)$/.exec(authorization ?? '');
    if (!match) throw new UnauthorizedException();
    try {
      const decoded = Buffer.from(match[1], 'base64').toString('utf8');
      const colon = decoded.indexOf(':');
      if (
        colon < 0 ||
        !equal(
          decodeURIComponent(decoded.slice(0, colon)),
          settings.clientId,
        ) ||
        !equal(
          decodeURIComponent(decoded.slice(colon + 1)),
          settings.clientSecret,
        )
      )
        throw new Error();
    } catch {
      throw new UnauthorizedException();
    }
    return settings;
  }

  private field(body: Record<string, unknown>, name: string): string {
    if (
      !body ||
      typeof body[name] !== 'string' ||
      (body[name] as string).length > 2048
    )
      throw new BadRequestException();
    return body[name] as string;
  }

  private async active(token: string) {
    if (!tokenPattern.test(token)) return null;
    const stored = await this.prisma.mcpAccessToken.findUnique({
      where: { tokenHash: hash(token) },
    });
    if (!stored || stored.revokedAt || stored.expiresAt.getTime() <= Date.now())
      return null;
    const user = await this.prisma.user.findUnique({
      where: { id: stored.userId },
      select: { id: true },
    });
    const member = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId: stored.orgId, userId: stored.userId } },
      select: { id: true, role: true },
    });
    if (!user || !member) return null;
    const scopes = stored.scopes.split(' ').filter(Boolean);
    // Re-evaluate role changes, including previously issued write/PII consent.
    if (
      member.role !== 'ADMIN' &&
      scopes.some((s) => s.endsWith(':write') || s === 'contacts:pii')
    )
      return null;
    if (
      !scopes.length ||
      scopes.some(
        (s) => !mcpTokenScopes.includes(s as (typeof mcpTokenScopes)[number]),
      )
    )
      return null;
    return { ...stored, scopeList: scopes };
  }

  async create(userId: string, dto: CreateMcpTokenDto) {
    this.settings();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash)))
      throw new UnauthorizedException();
    const member = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId: dto.orgId, userId } },
      select: { role: true },
    });
    if (
      !member ||
      (member.role !== 'ADMIN' &&
        dto.scopes.some((s) => s.endsWith(':write') || s === 'contacts:pii'))
    )
      throw new ForbiddenException();
    const token = 'mcp_pat_' + randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + dto.expiresInDays * 86400000);
    const record = await this.prisma.mcpAccessToken.create({
      data: {
        userId,
        orgId: dto.orgId,
        tokenHash: hash(token),
        scopes: [...new Set(dto.scopes)].join(' '),
        expiresAt,
      },
    });
    return {
      id: record.id,
      access_token: token,
      token_type: 'Bearer',
      expiresAt,
    };
  }

  async revoke(userId: string, id: string) {
    await this.prisma.mcpAccessToken.updateMany({
      where: { id, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: true };
  }

  async introspect(
    authorization: string | undefined,
    body: Record<string, unknown>,
  ) {
    const settings = this.client(authorization);
    const token = this.field(body, 'token');
    if (this.field(body, 'resource') !== settings.resource)
      return { active: false };
    const stored = await this.active(token);
    if (!stored) return { active: false };
    return {
      active: true,
      iss: settings.issuer,
      aud: settings.resource,
      sub: stored.userId,
      client_id: 'codex',
      jti: stored.id,
      scope: stored.scopes,
      org_ids: [stored.orgId],
      exp: Math.floor(stored.expiresAt.getTime() / 1000),
      operations: Object.keys(mcpOperations).filter((id) =>
        stored.scopeList.includes(mcpOperations[id].scope),
      ),
      organization_required_operations: Object.keys(mcpOperations).filter(
        (id) =>
          mcpOperations[id].organization &&
          stored.scopeList.includes(mcpOperations[id].scope),
      ),
    };
  }

  async exchange(
    authorization: string | undefined,
    body: Record<string, unknown>,
  ) {
    const settings = this.client(authorization);
    if (
      this.field(body, 'grant_type') !==
        'urn:ietf:params:oauth:grant-type:token-exchange' ||
      this.field(body, 'subject_token_type') !== tokenType ||
      this.field(body, 'audience') !== 'martech-api'
    )
      throw new BadRequestException();
    const stored = await this.active(this.field(body, 'subject_token'));
    if (!stored) throw new UnauthorizedException();
    const orgId =
      body.org_id === undefined ? undefined : this.field(body, 'org_id');
    if (orgId !== undefined && orgId !== stored.orgId)
      throw new ForbiddenException();
    if (
      this.field(body, 'actor_user_id') !== stored.userId ||
      this.field(body, 'actor_client_id') !== 'codex' ||
      this.field(body, 'actor_credential_id') !== stored.id
    )
      throw new ForbiddenException();
    const scopes = [
      ...new Set(this.field(body, 'scope').split(/\s+/).filter(Boolean)),
    ];
    if (!scopes.length || scopes.some((s) => !stored.scopeList.includes(s)))
      throw new ForbiddenException();
    const operationId = this.field(body, 'operation_id');
    const operation = Object.prototype.hasOwnProperty.call(
      mcpOperations,
      operationId,
    )
      ? mcpOperations[operationId]
      : undefined;
    if (
      !operation ||
      !scopes.includes(operation.scope) ||
      scopes.some((s) => s !== operation.scope && s !== 'contacts:pii')
    )
      throw new ForbiddenException();
    if (operation.organization && orgId === undefined)
      throw new ForbiddenException();
    const expiresIn = Math.min(
      60,
      Math.floor((stored.expiresAt.getTime() - Date.now()) / 1000),
    );
    if (expiresIn < 1) throw new UnauthorizedException();
    const accessToken = this.jwt.sign(
      { scope: scopes.join(' '), ...(orgId ? { org_id: orgId } : {}) },
      {
        secret: settings.secret,
        issuer: settings.issuer,
        audience: 'martech-api',
        subject: stored.userId,
        jwtid: randomUUID(),
        algorithm: 'HS256',
        expiresIn,
      },
    );
    return {
      access_token: accessToken,
      issued_token_type: tokenType,
      token_type: 'Bearer',
      expires_in: expiresIn,
      audience: 'martech-api',
      user_id: stored.userId,
      ...(orgId ? { org_id: orgId } : {}),
      scope: scopes.join(' '),
    };
  }
}
