import { BadRequestException, ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EmailOtpPurpose, OrganizationMemberRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { EmailOtpService, OTP_MAX_ATTEMPTS } from './email-otp.service';
import { AuthService } from './auth.service';

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const map: Record<string, unknown> = {
    'otp.secret': 'test-otp-secret-key',
    'jwt.secret': 'test-jwt-secret-key',
    'jwt.refreshTokenExpiresInDays': 90,
    ...overrides,
  };
  return {
    get: (key: string) => map[key],
  } as unknown as ConfigService;
}

describe('EmailOtpService & AuthService OTP flows', () => {
  it('issues an OTP, hashes it with HMAC-SHA256, and verifies it cleanly', async () => {
    const records: any[] = [];
    const prisma = {
      emailOtp: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockImplementation(async ({ where }) => {
          if (where.usedAt === null) {
            return [...records].reverse().find((r) => r.usedAt === null) ?? null;
          }
          return [...records].reverse()[0] ?? null;
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockImplementation(async ({ data }) => {
          const row = {
            id: `otp-${records.length + 1}`,
            attempts: 0,
            maxAttempts: OTP_MAX_ATTEMPTS,
            usedAt: null,
            createdAt: new Date(),
            ...data,
          };
          records.push(row);
          return row;
        }),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
    } as any;

    const mail = { sendOtpEmail: jest.fn().mockResolvedValue(undefined) } as any;
    const service = new EmailOtpService(prisma, makeConfig(), mail);

    const issued = await service.issueOtp('User@Example.com', EmailOtpPurpose.REGISTER, '127.0.0.1');
    expect(issued).toEqual({ expiresInSeconds: 600, retryAfterSeconds: 60 });
    expect(mail.sendOtpEmail).toHaveBeenCalledTimes(1);

    const sentPayload = mail.sendOtpEmail.mock.calls[0][0];
    expect(sentPayload.to).toBe('user@example.com');
    expect(sentPayload.code).toMatch(/^\d{6}$/);
    expect(records[0].codeHash).not.toBe(sentPayload.code);

    const verified = await service.verifyOtp('USER@example.com', EmailOtpPurpose.REGISTER, sentPayload.code);
    expect(verified.id).toBe('otp-1');
  });

  it('locks the OTP after 5 wrong verification attempts', async () => {
    const row: any = {
      id: 'otp-1',
      email: 'a@example.com',
      purpose: EmailOtpPurpose.REGISTER,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 5 * 60_000),
      usedAt: null,
      createdAt: new Date(),
    };
    const prisma = {
      emailOtp: {
        findFirst: jest.fn().mockImplementation(async () => (row.usedAt ? null : row)),
        update: jest.fn().mockImplementation(async ({ data }) => {
          Object.assign(row, data);
          return row;
        }),
        updateMany: jest.fn(),
      },
    } as any;
    const service = new EmailOtpService(
      prisma,
      makeConfig(),
      { sendOtpEmail: jest.fn() } as any,
    );
    row.codeHash = service.hashCode('a@example.com', EmailOtpPurpose.REGISTER, '123456');

    for (let i = 1; i <= 5; i++) {
      await expect(
        service.verifyOtp('a@example.com', EmailOtpPurpose.REGISTER, '999999'),
      ).rejects.toThrow(BadRequestException);
      expect(row.attempts).toBe(i);
    }
    expect(row.usedAt).toBeInstanceOf(Date);
    await expect(
      service.verifyOtp('a@example.com', EmailOtpPurpose.REGISTER, '123456'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects expired OTPs and marks them used', async () => {
    const row: any = {
      id: 'otp-exp',
      email: 'a@example.com',
      purpose: EmailOtpPurpose.RESET_PASSWORD,
      codeHash: 'deadbeef',
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = new EmailOtpService(
      { emailOtp: { findFirst: jest.fn().mockResolvedValue(row), updateMany } } as any,
      makeConfig(),
      { sendOtpEmail: jest.fn() } as any,
    );

    await expect(
      service.verifyOtp('a@example.com', EmailOtpPurpose.RESET_PASSWORD, '123456'),
    ).rejects.toThrow(BadRequestException);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'otp-exp', usedAt: null } }),
    );
  });

  it('enforces 60s resend cooldown and hourly email limit with 429', async () => {
    const serviceCooldown = new EmailOtpService(
      {
        emailOtp: {
          count: jest.fn().mockResolvedValue(0),
          findFirst: jest.fn().mockResolvedValue({ createdAt: new Date(Date.now() - 15_000) }),
        },
      } as any,
      makeConfig(),
      { sendOtpEmail: jest.fn() } as any,
    );

    await expect(
      serviceCooldown.issueOtp('a@example.com', EmailOtpPurpose.REGISTER, '1.2.3.4'),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

    const serviceHourly = new EmailOtpService(
      {
        emailOtp: {
          count: jest
            .fn()
            .mockResolvedValueOnce(0) // IP check
            .mockResolvedValueOnce(5), // Email hourly check
          findFirst: jest.fn().mockResolvedValue({ createdAt: new Date(Date.now() - 120_000) }),
        },
      } as any,
      makeConfig(),
      { sendOtpEmail: jest.fn() } as any,
    );

    await expect(
      serviceHourly.issueOtp('a@example.com', EmailOtpPurpose.REGISTER, '1.2.3.4'),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
  });

  it('creates verified member user + personal Organization on register and revokes tokens on resetPassword', async () => {
    const createdUser = {
      id: 'user-1',
      username: 'phuong.nguyen',
      email: 'phuong@example.com',
      role: 'member',
      emailVerifiedAt: null as Date | null,
    };
    const tx = {
      emailOtp: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }) => ({ ...createdUser, ...data })),
        update: jest.fn().mockResolvedValue(createdUser),
      },
      organization: {
        create: jest.fn().mockResolvedValue({ id: 'org-1', name: 'phuong.nguyen Workspace' }),
      },
      organizationMember: { create: jest.fn().mockResolvedValue({ id: 'mem-1' }) },
      refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };

    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(createdUser),
      },
      refreshToken: { create: jest.fn().mockResolvedValue({ id: 'rt-1' }) },
      $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
    } as any;

    const emailOtp = {
      normalizeEmail: (e: string) => e.trim().toLowerCase(),
      assertIpRateLimit: jest.fn().mockResolvedValue(undefined),
      issueOtp: jest.fn().mockResolvedValue({ expiresInSeconds: 600, retryAfterSeconds: 60 }),
      verifyOtp: jest.fn().mockResolvedValue({ id: 'otp-ok' }),
    } as any;

    const auth = new AuthService(
      prisma,
      { sign: jest.fn().mockReturnValue('jwt-access') } as unknown as JwtService,
      {} as any,
      { record: jest.fn() } as any,
      makeConfig(),
      emailOtp,
    );

    const regResult = await auth.register({
      username: 'phuong.nguyen',
      email: 'Phuong@Example.com',
      password: 'Password123',
      otp: '123456',
    });

    expect(regResult.access_token).toBe('jwt-access');
    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          username: 'phuong.nguyen',
          email: 'phuong@example.com',
          role: 'member',
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
    expect(tx.organization.create).toHaveBeenCalledWith({
      data: { name: 'phuong.nguyen Workspace', createdBy: 'user-1' },
    });
    expect(tx.organizationMember.create).toHaveBeenCalledWith({
      data: {
        orgId: 'org-1',
        userId: 'user-1',
        role: OrganizationMemberRole.ADMIN,
      },
    });

    // Anti-enumeration on forgot-password when email does not exist
    prisma.user.findUnique.mockResolvedValueOnce(null);
    const missingReset = await auth.requestPasswordResetOtp(
      { email: 'nobody@example.com' },
      '127.0.0.1',
    );
    expect(missingReset.sent).toBe(true);
    expect(emailOtp.issueOtp).not.toHaveBeenCalled();

    // Reset password updates hash and revokes all active refresh tokens
    prisma.user.findUnique.mockResolvedValueOnce(createdUser);
    const resetRes = await auth.resetPassword({
      email: 'Phuong@Example.com',
      otp: '654321',
      newPassword: 'NewPassword999',
    });
    expect(resetRes).toEqual({ reset: true });
    const updatedHash = tx.user.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare('NewPassword999', updatedHash)).toBe(true);
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rejects requestRegisterOtp with ConflictException when email already exists', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          username: 'other',
          email: 'taken@example.com',
        }),
      },
    } as any;
    const auth = new AuthService(
      prisma,
      { sign: jest.fn() } as any,
      {} as any,
      { record: jest.fn() } as any,
      makeConfig(),
      { normalizeEmail: (e: string) => e.trim().toLowerCase(), issueOtp: jest.fn() } as any,
    );

    await expect(
      auth.requestRegisterOtp({
        username: 'newuser',
        email: 'Taken@Example.com',
        password: 'Password123',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
