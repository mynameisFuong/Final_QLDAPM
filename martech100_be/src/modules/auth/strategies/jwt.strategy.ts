import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy, SecretOrKeyProvider } from 'passport-jwt';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../../common/types/authenticated-user.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const legacySecret = configService.get<string>('jwt.secret')!;
    const delegatedSecret = configService.get<string>(
      'MCP_DELEGATED_JWT_SECRET',
    );
    const delegatedIssuer = configService.get<string>(
      'MCP_DELEGATED_JWT_ISSUER',
    );
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256'],
      secretOrKeyProvider: ((_request, token, done) => {
        try {
          const claims = JSON.parse(
            Buffer.from(token.split('.')[1], 'base64url').toString(),
          );
          if (claims.aud === 'martech-api') {
            if (
              !delegatedIssuer ||
              !delegatedSecret ||
              delegatedSecret.length < 32 ||
              delegatedSecret === legacySecret
            )
              return done(new UnauthorizedException());
            return done(null, delegatedSecret);
          }
          return done(null, legacySecret);
        } catch {
          return done(new UnauthorizedException());
        }
      }) as SecretOrKeyProvider,
    });
  }

  async validate(
    payload: AuthenticatedUser & {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      org_id?: string;
      scope?: string;
    },
  ): Promise<AuthenticatedUser> {
    const delegated = payload.aud === 'martech-api';
    if (
      delegated &&
      (payload.iss !==
        this.configService.get<string>('MCP_DELEGATED_JWT_ISSUER') ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        !Number.isInteger(payload.exp) ||
        typeof payload.scope !== 'string' ||
        (payload.org_id !== undefined &&
          (typeof payload.org_id !== 'string' || !payload.org_id)))
    )
      throw new UnauthorizedException();
    const userId = delegated ? payload.sub! : payload.id;
    if (!userId) throw new UnauthorizedException();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new UnauthorizedException();
    }
    if (delegated && payload.org_id) {
      const membership = await this.prisma.organizationMember.findUnique({
        where: { orgId_userId: { orgId: payload.org_id, userId } },
        select: { id: true },
      });
      if (!membership) throw new UnauthorizedException();
    }
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      ...(delegated
        ? {
            delegated: {
              orgId: payload.org_id,
              scopes: payload.scope!.split(/\s+/).filter(Boolean),
            },
          }
        : {}),
    };
  }
}
