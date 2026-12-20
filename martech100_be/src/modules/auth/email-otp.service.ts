import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { EmailOtp, EmailOtpPurpose } from '@prisma/client';
import * as crypto from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 60_000;
export const OTP_MAX_PER_HOUR_EMAIL = 5;
export const OTP_MAX_PER_15M_IP = 10;
export const OTP_MAX_ATTEMPTS = 5;

@Injectable()
export class EmailOtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {}

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  hashCode(email: string, purpose: EmailOtpPurpose, code: string): string {
    const secret =
      this.configService.get<string>('otp.secret') ||
      this.configService.get<string>('jwt.secret') ||
      'martech-otp-fallback';
    return crypto
      .createHmac('sha256', secret)
      .update(`${purpose}:${this.normalizeEmail(email)}:${code}`)
      .digest('hex');
  }

  async assertIpRateLimit(ipAddress?: string | null): Promise<void> {
    if (!ipAddress) return;
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60_000);
    const recentByIp = await this.prisma.emailOtp.count({
      where: {
        ipAddress,
        createdAt: { gte: fifteenMinutesAgo },
      },
    });
    if (recentByIp >= OTP_MAX_PER_15M_IP) {
      throw new HttpException(
        {
          message:
            'Bạn đã yêu cầu quá nhiều mã xác thực. Vui lòng thử lại sau ít phút.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async assertEmailRateLimits(
    normalizedEmail: string,
    purpose: EmailOtpPurpose,
  ): Promise<void> {
    const now = Date.now();
    const latest = await this.prisma.emailOtp.findFirst({
      where: { email: normalizedEmail, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (latest) {
      const elapsedMs = now - latest.createdAt.getTime();
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000),
        );
        throw new HttpException(
          {
            message: `Vui lòng đợi ${retryAfterSeconds} giây trước khi gửi lại mã.`,
            retryAfterSeconds,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const oneHourAgo = new Date(now - 60 * 60_000);
    const recentByEmail = await this.prisma.emailOtp.count({
      where: {
        email: normalizedEmail,
        purpose,
        createdAt: { gte: oneHourAgo },
      },
    });
    if (recentByEmail >= OTP_MAX_PER_HOUR_EMAIL) {
      throw new HttpException(
        {
          message:
            'Email này đã nhận quá số lần mã xác thực cho phép trong 1 giờ. Vui lòng thử lại sau.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async issueOtp(
    email: string,
    purpose: EmailOtpPurpose,
    ipAddress?: string | null,
  ): Promise<{ expiresInSeconds: number; retryAfterSeconds: number }> {
    const normalizedEmail = this.normalizeEmail(email);
    await this.assertIpRateLimit(ipAddress);
    await this.assertEmailRateLimits(normalizedEmail, purpose);

    const code = String(crypto.randomInt(100_000, 1_000_000));
    const codeHash = this.hashCode(normalizedEmail, purpose, code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

    await this.prisma.emailOtp.updateMany({
      where: { email: normalizedEmail, purpose, usedAt: null },
      data: { usedAt: now },
    });

    const created = await this.prisma.emailOtp.create({
      data: {
        email: normalizedEmail,
        purpose,
        codeHash,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt,
        ipAddress: ipAddress ? ipAddress.slice(0, 64) : null,
      },
    });

    try {
      await this.mailService.sendOtpEmail({
        to: normalizedEmail,
        code,
        purpose,
        expiresMinutes: OTP_TTL_MS / 60_000,
      });
    } catch (error) {
      await this.prisma.emailOtp.updateMany({
        where: { id: created.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Không gửi được email xác thực lúc này. Vui lòng thử lại sau.',
      );
    }

    return {
      expiresInSeconds: OTP_TTL_MS / 1000,
      retryAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    };
  }

  async verifyOtp(
    email: string,
    purpose: EmailOtpPurpose,
    otp: string,
  ): Promise<EmailOtp> {
    const normalizedEmail = this.normalizeEmail(email);
    const latest = await this.prisma.emailOtp.findFirst({
      where: { email: normalizedEmail, purpose, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    if (!latest) {
      throw new BadRequestException(
        'Mã xác thực không tồn tại hoặc đã được sử dụng. Vui lòng yêu cầu mã mới.',
      );
    }

    if (latest.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.emailOtp.updateMany({
        where: { id: latest.id, usedAt: null },
        data: { usedAt: now },
      });
      throw new BadRequestException(
        'Mã xác thực đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.',
      );
    }

    if (latest.attempts >= latest.maxAttempts) {
      await this.prisma.emailOtp.updateMany({
        where: { id: latest.id, usedAt: null },
        data: { usedAt: now },
      });
      throw new BadRequestException(
        'Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.',
      );
    }

    const expectedHex = this.hashCode(normalizedEmail, purpose, otp.trim());
    const storedBuf = Buffer.from(latest.codeHash, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const matches =
      storedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(storedBuf, expectedBuf);

    if (!matches) {
      const nextAttempts = latest.attempts + 1;
      const exhausted = nextAttempts >= latest.maxAttempts;
      await this.prisma.emailOtp.update({
        where: { id: latest.id },
        data: {
          attempts: nextAttempts,
          ...(exhausted ? { usedAt: now } : {}),
        },
      });
      throw new BadRequestException(
        exhausted
          ? 'Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.'
          : `Mã xác thực không đúng. Bạn còn ${latest.maxAttempts - nextAttempts} lần thử.`,
      );
    }

    return latest;
  }

  @Cron('0 * * * *')
  async cleanupExpiredOtps(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60_000);
    await this.prisma.emailOtp.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
  }
}
