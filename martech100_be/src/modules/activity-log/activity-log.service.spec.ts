import { PrismaService } from '../../prisma/prisma.service';
import { ActivityLogService } from './activity-log.service';

describe('ActivityLogService', () => {
  const prisma = { activityLog: { create: jest.fn() } };
  const service = new ActivityLogService(prisma as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  it('writes a row with the given type and options', async () => {
    prisma.activityLog.create.mockResolvedValue({});

    await service.record('LOGIN_SUCCESS', { userId: 'user-a' });

    expect(prisma.activityLog.create).toHaveBeenCalledWith({
      data: {
        type: 'LOGIN_SUCCESS',
        userId: 'user-a',
        path: undefined,
        metadata: undefined,
        ip: undefined,
        userAgent: undefined,
      },
    });
  });

  it('defaults userId to null when not given, e.g. a failed login', async () => {
    prisma.activityLog.create.mockResolvedValue({});

    await service.record('LOGIN_FAILED', {
      metadata: { usernameAttempted: 'khuong' },
    });

    expect(prisma.activityLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'LOGIN_FAILED',
          userId: null,
          metadata: { usernameAttempted: 'khuong' },
        }),
      }),
    );
  });

  it('never throws when the write itself fails', async () => {
    prisma.activityLog.create.mockRejectedValue(new Error('db down'));

    await expect(
      service.record('PAGE_VIEW', { userId: 'user-a', path: '/inbox' }),
    ).resolves.toBeUndefined();
  });
});
