import { Prisma, PrismaClient } from '@prisma/client';
import { BULK_CACHE_TTL_MS, LookupVerdict } from './zalo-bulk.types';

type Client = Prisma.TransactionClient | PrismaClient;

export async function readLookupCache(
  client: Client,
  accountId: string,
  phone: string,
  now: Date,
): Promise<LookupVerdict | null> {
  const row = await client.zaloBulkLookupCache.findUnique({
    where: { accountId_phone: { accountId, phone } },
  });
  if (row) {
    const ttl =
      BULK_CACHE_TTL_MS[row.outcome as keyof typeof BULK_CACHE_TTL_MS];
    if (ttl && now.getTime() - row.resolvedAt.getTime() <= ttl) {
      if (row.outcome === 'RESOLVED' && row.targetUserId)
        return {
          kind: 'RESOLVED',
          userId: row.targetUserId,
          displayName: row.displayName,
        };
      if (row.outcome === 'NOT_FOUND') return { kind: 'NOT_FOUND' };
      if (row.outcome === 'SEARCH_RESTRICTED' && row.errorCode)
        return {
          kind: 'SEARCH_RESTRICTED',
          code: row.errorCode,
          providerCode: row.providerCode,
          detail: row.errorDetail,
        };
      if (row.outcome === 'CANNOT_MESSAGE' && row.errorCode)
        return {
          kind: 'CANNOT_MESSAGE',
          code: row.errorCode,
          providerCode: row.providerCode,
          detail: row.errorDetail,
        };
    }
  }
  return null;
}

export async function invalidateLookupCache(
  client: Client,
  accountId: string,
  phone: string,
) {
  if (typeof client.zaloBulkLookupCache?.deleteMany !== 'function') return;
  await client.zaloBulkLookupCache.deleteMany({
    where: { accountId, phone },
  });
}

export function writeLookupCache(
  client: Client,
  accountId: string,
  phone: string,
  verdict: LookupVerdict,
) {
  const restricted =
    verdict.kind === 'SEARCH_RESTRICTED' || verdict.kind === 'CANNOT_MESSAGE';
  const data = {
    outcome: verdict.kind,
    targetUserId: verdict.kind === 'RESOLVED' ? verdict.userId : null,
    displayName: verdict.kind === 'RESOLVED' ? verdict.displayName : null,
    errorCode: restricted ? verdict.code : null,
    providerCode: restricted ? verdict.providerCode : null,
    errorDetail: restricted ? verdict.detail : null,
  };
  return client.zaloBulkLookupCache.upsert({
    where: { accountId_phone: { accountId, phone } },
    create: { accountId, phone, ...data },
    update: data,
  });
}
