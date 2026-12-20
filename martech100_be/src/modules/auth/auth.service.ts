import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EmailOtpPurpose, OrganizationMemberRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { assertLocalDemoDatabase } from '../../common/local-demo-database';
import { PrismaService } from '../../prisma/prisma.service';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { UsersService } from '../users/users.service';
import { EmailOtpService } from './email-otp.service';
import { LocalMcpTokenDto } from './dto/local-mcp-token.dto';
import { RegisterDto } from './dto/register.dto';
import { RequestPasswordResetOtpDto } from './dto/request-password-reset-otp.dto';
import { RequestRegisterOtpDto } from './dto/request-register-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import {
  generateRefreshToken,
  hashRefreshToken,
} from './utils/refresh-token.util';

const SALT_ROUNDS = 10;

@Injectable()
export class AuthService {
  /**
   * Short window after a legitimate rotation where a concurrent duplicate
   * refresh (e.g. from a second browser tab racing across the network) is
   * rejected without triggering full-account reuse revocation.
   */
  private static readonly ROTATION_RACE_GRACE_MS = 10_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly activityLog: ActivityLogService,
    private readonly configService: ConfigService,
    private readonly emailOtp: EmailOtpService,
  ) {}

  /** Used by LocalStrategy. Returns the user without the hash, or null. */
  async validateUser(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser | null> {
    const user = await this.prisma.user.findUnique({ where: { username } });
    if (!user) {
      void this.activityLog.record('LOGIN_FAILED', {
        metadata: { usernameAttempted: username },
      });
      return null;
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      void this.activityLog.record('LOGIN_FAILED', {
        metadata: { usernameAttempted: username },
      });
      return null;
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };
  }

  /** Issues an access + refresh token pair for an already-validated user (set on req.user by Passport). */
  async login(user: AuthenticatedUser) {
    void this.activityLog.record('LOGIN_SUCCESS', { userId: user.id });
    const refreshToken = await this.issueRefreshToken(user.id);
    return {
      access_token: this.jwtService.sign(user),
      refresh_token: refreshToken,
      user,
    };
  }

  async issueLocalMcpToken(userId: string, dto: LocalMcpTokenDto) {
    assertLocalDemoDatabase('MCP_LOCAL_DEMO_EXCHANGE');
    const secret = this.configService.get<string>('MCP_DELEGATED_JWT_SECRET');
    const issuer = this.configService.get<string>('MCP_DELEGATED_JWT_ISSUER');
    if (
      !issuer ||
      !secret ||
      secret.length < 32 ||
      secret === this.configService.get<string>('jwt.secret')
    )
      throw new ServiceUnavailableException();
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId: dto.orgId, userId } },
      select: { id: true },
    });
    if (!membership) throw new ForbiddenException();
    const expiresAt = Math.floor(Date.now() / 1000) + 60;
    const scopes = [...new Set(dto.scopes)];
    const accessToken = this.jwtService.sign(
      { org_id: dto.orgId, scope: scopes.join(' ') },
      {
        secret,
        issuer,
        audience: 'martech-api',
        subject: userId,
        expiresIn: 60,
        algorithm: 'HS256',
      },
    );
    return {
      accessToken,
      audience: 'martech-api',
      userId,
      orgId: dto.orgId,
      scopes,
      expiresAt: expiresAt * 1000,
    };
  }

  /**
   * Step 1 of email-verified signup: validates uniqueness of username & email,
   * then sends a 6-digit OTP to the personal email address.
   */
  async requestRegisterOtp(dto: RequestRegisterOtpDto, ipAddress?: string) {
    const username = dto.username.trim();
    const email = this.emailOtp.normalizeEmail(dto.email);
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { username: true, email: true },
    });
    if (existing) {
      throw new ConflictException(
        existing.email === email
          ? 'Email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng Quên mật khẩu.'
          : 'Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.',
      );
    }

    const issued = await this.emailOtp.issueOtp(
      email,
      EmailOtpPurpose.REGISTER,
      ipAddress,
    );
    return {
      sent: true,
      ...issued,
    };
  }

  /**
   * Self-service signup verified by Email OTP. Atomically consumes the OTP,
   * creates the `member` user, provisions a personal Organization (making the
   * new user its ADMIN so workspace features work right away), and logs them in.
   */
  async register(dto: RegisterDto) {
    const username = dto.username.trim();
    const email = this.emailOtp.normalizeEmail(dto.email);

    const otpRecord = await this.emailOtp.verifyOtp(
      email,
      EmailOtpPurpose.REGISTER,
      dto.otp,
    );

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const now = new Date();

    const created = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.emailOtp.updateMany({
        where: { id: otpRecord.id, usedAt: null },
        data: { usedAt: now },
      });
      if (consumed.count === 0) {
        throw new BadRequestException(
          'Mã xác thực đã được sử dụng. Vui lòng yêu cầu mã mới.',
        );
      }

      const existing = await tx.user.findFirst({
        where: { OR: [{ username }, { email }] },
        select: { username: true, email: true },
      });
      if (existing) {
        throw new ConflictException(
          existing.email === email
            ? 'Email này đã được đăng ký.'
            : 'Tên đăng nhập đã tồn tại.',
        );
      }

      const userRow = await tx.user.create({
        data: {
          username,
          email,
          passwordHash,
          role: 'member',
          emailVerifiedAt: now,
        },
      });

      const org = await tx.organization.create({
        data: {
          name: `${username} Workspace`.slice(0, 120),
          createdBy: userRow.id,
        },
      });

      await tx.organizationMember.create({
        data: {
          orgId: org.id,
          userId: userRow.id,
          role: OrganizationMemberRole.ADMIN,
        },
      });

      return userRow;
    });

    const user: AuthenticatedUser = {
      id: created.id,
      username: created.username,
      email: created.email,
      role: created.role,
    };

    void this.activityLog.record('REGISTER_SUCCESS', { userId: user.id });
    return this.login(user);
  }

  /**
   * Step 1 of self-service password recovery. Always returns a neutral success
   * response to prevent account email enumeration, while only sending mail if
   * the email belongs to an existing account.
   */
  async requestPasswordResetOtp(
    dto: RequestPasswordResetOtpDto,
    ipAddress?: string,
  ) {
    const email = this.emailOtp.normalizeEmail(dto.email);
    await this.emailOtp.assertIpRateLimit(ipAddress);

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (user) {
      await this.emailOtp.issueOtp(
        email,
        EmailOtpPurpose.RESET_PASSWORD,
        ipAddress,
      );
    }

    return {
      sent: true,
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
      message:
        'Nếu email đã đăng ký trong hệ thống, mã xác thực 6 số đã được gửi tới hộp thư của bạn.',
    };
  }

  /**
   * Step 2 of self-service password recovery. Verifies the Email OTP, updates
   * the password hash, marks the email verified if not already, and revokes all
   * active refresh tokens across devices.
   */
  async resetPassword(dto: ResetPasswordDto) {
    const email = this.emailOtp.normalizeEmail(dto.email);
    const otpRecord = await this.emailOtp.verifyOtp(
      email,
      EmailOtpPurpose.RESET_PASSWORD,
      dto.otp,
    );

    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!user) {
      throw new BadRequestException('Mã xác thực không hợp lệ hoặc đã hết hạn.');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, SALT_ROUNDS);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.emailOtp.updateMany({
        where: { id: otpRecord.id, usedAt: null },
        data: { usedAt: now },
      });
      if (consumed.count === 0) {
        throw new BadRequestException(
          'Mã xác thực đã được sử dụng. Vui lòng yêu cầu mã mới.',
        );
      }

      await tx.emailOtp.updateMany({
        where: {
          email,
          purpose: EmailOtpPurpose.RESET_PASSWORD,
          usedAt: null,
        },
        data: { usedAt: now },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: now }),
        },
      });

      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    void this.activityLog.record('PASSWORD_RESET_SUCCESS', { userId: user.id });
    return { reset: true };
  }

  /**
   * Exchanges a still-valid refresh token for a new access + refresh token
   * pair, rotating the refresh token (the old hash is marked revoked and
   * replaced) so a leaked token can only be used once before detection.
   *
   * If the incoming token matches an *already revoked* row, it means a
   * refresh token was reused after rotation — the strongest signal available
   * here that it leaked — so every refresh token for that user is revoked,
   * forcing a fresh login everywhere.
   */
  async refresh(dto: RefreshTokenDto) {
    const tokenHash = hashRefreshToken(dto.refresh_token);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!stored) {
      throw new UnauthorizedException();
    }

    if (stored.revokedAt) {
      const isRecentRotationRace =
        Boolean(stored.replacedByTokenHash) &&
        Date.now() - stored.revokedAt.getTime() <
          AuthService.ROTATION_RACE_GRACE_MS;
      if (!isRecentRotationRace) {
        void this.activityLog.record('REFRESH_TOKEN_REUSE_DETECTED', {
          userId: stored.userId,
        });
        await this.prisma.refreshToken.updateMany({
          where: { userId: stored.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      throw new UnauthorizedException();
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException();
    }

    const user = await this.prisma.user.findUnique({
      where: { id: stored.userId },
    });
    if (!user) {
      throw new UnauthorizedException();
    }

    const newRefreshToken = generateRefreshToken();
    const newTokenHash = hashRefreshToken(newRefreshToken);
    // Keep the original login's expiry so sessions enforce a fixed lifetime
    // (default 7 days) instead of sliding forever on every refresh.
    const expiresAt = stored.expiresAt;

    const rotated = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date(), replacedByTokenHash: newTokenHash },
      });
      if (updated.count !== 1) return false;
      await tx.refreshToken.create({
        data: { userId: user.id, tokenHash: newTokenHash, expiresAt },
      });
      return true;
    });

    if (!rotated) {
      throw new UnauthorizedException();
    }

    const authenticatedUser: AuthenticatedUser = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };

    return {
      access_token: this.jwtService.sign(authenticatedUser),
      refresh_token: newRefreshToken,
      user: authenticatedUser,
    };
  }

  /** Revokes a refresh token so it can no longer be exchanged. Idempotent — an unknown token is not an error. */
  async logout(dto: RefreshTokenDto): Promise<void> {
    const tokenHash = hashRefreshToken(dto.refresh_token);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueRefreshToken(userId: string): Promise<string> {
    const token = generateRefreshToken();
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(token),
        expiresAt: this.refreshTokenExpiryDate(),
      },
    });
    return token;
  }

  private refreshTokenExpiryDate(): Date {
    const days =
      this.configService.get<number>('jwt.refreshTokenExpiresInDays') ?? 7;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }
}
