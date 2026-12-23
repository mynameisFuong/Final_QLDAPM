import { UnauthorizedException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { AuthService } from './auth.service';
import { hashRefreshToken } from './utils/refresh-token.util';

describe('AuthService refresh token rotation and 7-day session', () => {
  const user: AuthenticatedUser = {
    id: 'user-1',
    username: 'alice',
    email: 'alice@example.com',
    role: 'member',
  };

  function createService(overrides?: { refreshDays?: number }) {
    const refreshTokenCreate = jest.fn().mockResolvedValue({});
    const refreshTokenFindUnique = jest.fn();
    const refreshTokenUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const userFindUnique = jest.fn().mockResolvedValue(user);

    const tx = {
      refreshToken: {
        updateMany: refreshTokenUpdateMany,
        create: refreshTokenCreate,
      },
    };

    const prisma = {
      refreshToken: {
        create: refreshTokenCreate,
        findUnique: refreshTokenFindUnique,
        updateMany: refreshTokenUpdateMany,
      },
      user: {
        findUnique: userFindUnique,
      },
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    };

    const jwtService = {
      sign: jest.fn().mockReturnValue('signed-access-jwt'),
    };

    const activityLog = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'jwt.refreshTokenExpiresInDays') {
          return overrides?.refreshDays;
        }
        return undefined;
      }),
    };

    const service = new AuthService(
      prisma as never,
      jwtService as never,
      {} as never,
      activityLog as never,
      configService as never,
      {} as never,
    );

    return {
      service,
      prisma,
      activityLog,
      refreshTokenCreate,
      refreshTokenFindUnique,
      refreshTokenUpdateMany,
    };
  }

  it('does not log a successful login if session persistence fails', async () => {
    const { service, refreshTokenCreate, activityLog } = createService();
    refreshTokenCreate.mockRejectedValueOnce(new Error('write failed'));
    await expect(service.login(user)).rejects.toThrow('write failed');
    expect(activityLog.record).not.toHaveBeenCalled();
  });

  it('defaults refresh token expiry to 7 days on login', async () => {
    const { service, refreshTokenCreate } = createService();
    const before = Date.now();
    await service.login(user);
    const after = Date.now();

    expect(refreshTokenCreate).toHaveBeenCalledTimes(1);
    const expiresAt: Date = refreshTokenCreate.mock.calls[0][0].data.expiresAt;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + sevenDaysMs);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(after + sevenDaysMs);
  });

  it('preserves original login expiresAt on refresh rotation (absolute 7-day window)', async () => {
    const { service, refreshTokenFindUnique, refreshTokenCreate } =
      createService();
    const originalExpiresAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const rawToken = 'raw-refresh-token';

    refreshTokenFindUnique.mockResolvedValue({
      id: 'rt-1',
      userId: user.id,
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: originalExpiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
    });

    const result = await service.refresh({ refresh_token: rawToken });

    expect(result.access_token).toBe('signed-access-jwt');
    expect(result.refresh_token).toBeTruthy();
    expect(refreshTokenCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: user.id,
        expiresAt: originalExpiresAt,
      }),
    });
  });

  it('rejects a recently rotated token within the race grace window without revoking all sessions', async () => {
    const {
      service,
      refreshTokenFindUnique,
      refreshTokenUpdateMany,
      activityLog,
    } = createService();

    refreshTokenFindUnique.mockResolvedValue({
      id: 'rt-1',
      userId: user.id,
      tokenHash: hashRefreshToken('raced-token'),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(Date.now() - 2_000),
      replacedByTokenHash: 'replacement-hash',
    });

    await expect(
      service.refresh({ refresh_token: 'raced-token' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(refreshTokenUpdateMany).not.toHaveBeenCalled();
    expect(activityLog.record).not.toHaveBeenCalledWith(
      'REFRESH_TOKEN_REUSE_DETECTED',
      expect.anything(),
    );
  });

  it('revokes all user refresh tokens when a revoked token is reused outside the grace window', async () => {
    const {
      service,
      refreshTokenFindUnique,
      refreshTokenUpdateMany,
      activityLog,
    } = createService();

    refreshTokenFindUnique.mockResolvedValue({
      id: 'rt-1',
      userId: user.id,
      tokenHash: hashRefreshToken('stolen-token'),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(Date.now() - 30_000),
      replacedByTokenHash: 'replacement-hash',
    });

    await expect(
      service.refresh({ refresh_token: 'stolen-token' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(activityLog.record).toHaveBeenCalledWith(
      'REFRESH_TOKEN_REUSE_DETECTED',
      { userId: user.id },
    );
    expect(refreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('throws UnauthorizedException if concurrent rotation wins the atomic update', async () => {
    const {
      service,
      refreshTokenFindUnique,
      refreshTokenUpdateMany,
      refreshTokenCreate,
    } = createService();

    refreshTokenFindUnique.mockResolvedValue({
      id: 'rt-1',
      userId: user.id,
      tokenHash: hashRefreshToken('concurrent-token'),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      replacedByTokenHash: null,
    });
    refreshTokenUpdateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.refresh({ refresh_token: 'concurrent-token' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(refreshTokenCreate).not.toHaveBeenCalled();
  });
});
