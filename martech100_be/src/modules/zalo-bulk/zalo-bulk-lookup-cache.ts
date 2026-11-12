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
  if (!row) return null;
  const ttl = BULK_CACHE_TTL_MS[row.outcome as keyof typeof BULK_CACHE_TTL_MS];
  if (!ttl || now.getTime() - row.resolvedAt.getTime() > ttl) return null;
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
  return null;
}

export function writeLookupCache(
  client: Client,
  accountId: string,
  phone: string,
  verdict: LookupVerdict,
) {
  const data = {
    outcome: verdict.kind,
    targetUserId: verdict.kind === 'RESOLVED' ? verdict.userId : null,
    displayName: verdict.kind === 'RESOLVED' ? verdict.displayName : null,
    errorCode: verdict.kind === 'SEARCH_RESTRICTED' ? verdict.code : null,
    providerCode:
      verdict.kind === 'SEARCH_RESTRICTED' ? verdict.providerCode : null,
    errorDetail: verdict.kind === 'SEARCH_RESTRICTED' ? verdict.detail : null,
  };
  return client.zaloBulkLookupCache.upsert({
    where: { accountId_phone: { accountId, phone } },
    create: { accountId, phone, ...data },
    update: data,
  });
}
