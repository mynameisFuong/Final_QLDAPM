import { BULK_CACHE_TTL_MS } from './zalo-bulk.types';
import {
  invalidateLookupCache,
  readLookupCache,
} from './zalo-bulk-lookup-cache';

function mockClient(overrides?: {
  findUnique?: jest.Mock;
  findFirst?: jest.Mock;
  deleteMany?: jest.Mock;
}) {
  return {
    zaloBulkLookupCache: {
      findUnique: overrides?.findUnique ?? jest.fn().mockResolvedValue(null),
      findFirst: overrides?.findFirst ?? jest.fn(),
      deleteMany: overrides?.deleteMany ?? jest.fn().mockResolvedValue({ count: 1 }),
    },
  } as unknown as Parameters<typeof readLookupCache>[0];
}

describe('zalo-bulk lookup cache', () => {
  const now = new Date('2026-12-04T09:00:00.000Z');

  it('returns RESOLVED verdict when the same accountId has a fresh cached row', async () => {
    const findUnique = jest.fn().mockResolvedValue({
      outcome: 'RESOLVED',
      targetUserId: 'uid-acc-a',
      displayName: 'Linh Le',
      resolvedAt: new Date(now.getTime() - 60_000),
    });
    const client = mockClient({ findUnique });

    await expect(
      readLookupCache(client, 'acc-a', '+84965398288', now),
    ).resolves.toEqual({
      kind: 'RESOLVED',
      userId: 'uid-acc-a',
      displayName: 'Linh Le',
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { accountId_phone: { accountId: 'acc-a', phone: '+84965398288' } },
    });
  });

  it('returns null and never shares a foreign account UID on cache miss', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const findFirst = jest.fn().mockResolvedValue({
      accountId: 'acc-other',
      outcome: 'RESOLVED',
      targetUserId: 'uid-from-other-account',
      displayName: 'Foreign',
      resolvedAt: new Date(now.getTime() - 60_000),
    });
    const client = mockClient({ findUnique, findFirst });

    await expect(
      readLookupCache(client, 'acc-a', '+84965398288', now),
    ).resolves.toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('returns null when the cached entry is expired past RESOLVED TTL', async () => {
    const findUnique = jest.fn().mockResolvedValue({
      outcome: 'RESOLVED',
      targetUserId: 'uid-acc-a',
      displayName: 'Linh Le',
      resolvedAt: new Date(now.getTime() - BULK_CACHE_TTL_MS.RESOLVED - 1),
    });
    const client = mockClient({ findUnique });

    await expect(
      readLookupCache(client, 'acc-a', '+84965398288', now),
    ).resolves.toBeNull();
  });

  it('returns CANNOT_MESSAGE, SEARCH_RESTRICTED, and NOT_FOUND for the same account within TTL', async () => {
    const recent = new Date(now.getTime() - 10_000);

    const cannotMessage = mockClient({
      findUnique: jest.fn().mockResolvedValue({
        outcome: 'CANNOT_MESSAGE',
        errorCode: 'RECIPIENT_ACCOUNT_BLOCKED',
        providerCode: '210',
        errorDetail: 'Blocked',
        resolvedAt: recent,
      }),
    });
    await expect(
      readLookupCache(cannotMessage, 'acc-a', '+84900000001', now),
    ).resolves.toEqual({
      kind: 'CANNOT_MESSAGE',
      code: 'RECIPIENT_ACCOUNT_BLOCKED',
      providerCode: '210',
      detail: 'Blocked',
    });

    const searchRestricted = mockClient({
      findUnique: jest.fn().mockResolvedValue({
        outcome: 'SEARCH_RESTRICTED',
        errorCode: 'ZALO_SEARCH_RESTRICTED',
        providerCode: '212',
        errorDetail: 'Restricted',
        resolvedAt: recent,
      }),
    });
    await expect(
      readLookupCache(searchRestricted, 'acc-a', '+84900000002', now),
    ).resolves.toEqual({
      kind: 'SEARCH_RESTRICTED',
      code: 'ZALO_SEARCH_RESTRICTED',
      providerCode: '212',
      detail: 'Restricted',
    });

    const notFound = mockClient({
      findUnique: jest.fn().mockResolvedValue({
        outcome: 'NOT_FOUND',
        resolvedAt: recent,
      }),
    });
    await expect(
      readLookupCache(notFound, 'acc-a', '+84900000003', now),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
  });

  it('invalidates cached lookup rows for the given accountId and phone', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const client = mockClient({ deleteMany });

    await invalidateLookupCache(client, 'acc-a', '+84965398288');

    expect(deleteMany).toHaveBeenCalledWith({
      where: { accountId: 'acc-a', phone: '+84965398288' },
    });
  });
});
