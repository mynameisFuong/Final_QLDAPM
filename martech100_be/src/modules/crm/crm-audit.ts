import { Prisma } from '@prisma/client';
import { CrmScope } from './crm-access.service';

export function recordCrmActivity(
  tx: Prisma.TransactionClient,
  scope: CrmScope,
  action: string,
  data: Prisma.InputJsonValue,
  profileId?: string,
) {
  return tx.crmActivity.create({
    data: {
      scopeKey: scope.scopeKey,
      actorId: scope.userId,
      action,
      data,
      profileId,
    },
  });
}
