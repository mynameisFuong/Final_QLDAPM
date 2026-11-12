import { Prisma } from '@prisma/client';
import {
  BULK_EXHAUSTIBLE_CUSTOMER_FAILURES,
  BULK_LOOKUP_MAX_ATTEMPTS,
  BULK_PERMANENT_CUSTOMER_FAILURES,
} from './zalo-bulk.types';

interface SettledRecipient {
  id: string;
  rowNumber: number;
  status: string;
  errorCode: string | null;
  providerCode: string | null;
  errorDetail: string | null;
}

export async function settleCustomerFailures(
  tx: Prisma.TransactionClient,
  campaignId: string,
): Promise<number> {
  const open = { campaignId, status: { in: ['PENDING', 'PROCESSING'] } };
  const [byCode, byMessage] = await Promise.all([
    tx.zaloBulkRecipient.findMany({
      where: {
        ...open,
        OR: [
          { errorCode: { in: Object.keys(BULK_PERMANENT_CUSTOMER_FAILURES) } },
          {
            errorCode: { in: Object.keys(BULK_EXHAUSTIBLE_CUSTOMER_FAILURES) },
            lookupAttempts: { gte: BULK_LOOKUP_MAX_ATTEMPTS },
          },
        ],
      },
      select: {
        id: true,
        rowNumber: true,
        errorCode: true,
        providerCode: true,
        errorDetail: true,
      },
    }),
    tx.zaloBulkRecipient.findMany({
      where: {
        ...open,
        messages: { some: { status: { in: ['REJECTED', 'UNKNOWN'] } } },
      },
      select: {
        id: true,
        rowNumber: true,
        messages: {
          where: { status: { in: ['REJECTED', 'UNKNOWN'] } },
          take: 1,
          select: {
            status: true,
            errorCode: true,
            providerCode: true,
            errorDetail: true,
          },
        },
      },
    }),
  ]);
  const settled = new Map<string, SettledRecipient>();
  for (const recipient of byMessage) {
    const [message] = recipient.messages;
    settled.set(recipient.id, {
      id: recipient.id,
      rowNumber: recipient.rowNumber,
      status:
        message.status === 'REJECTED'
          ? (BULK_PERMANENT_CUSTOMER_FAILURES[message.errorCode ?? ''] ??
            'CANNOT_MESSAGE')
          : 'UNKNOWN_ERROR',
      errorCode: message.errorCode,
      providerCode: message.providerCode,
      errorDetail: message.errorDetail,
    });
  }
  for (const recipient of byCode) {
    const code = recipient.errorCode ?? '';
    settled.set(recipient.id, {
      ...recipient,
      status:
        BULK_PERMANENT_CUSTOMER_FAILURES[code] ??
        BULK_EXHAUSTIBLE_CUSTOMER_FAILURES[code],
    });
  }
  for (const recipient of settled.values()) {
    await tx.zaloBulkRecipient.update({
      where: { id: recipient.id },
      data: {
        status: recipient.status,
        errorCode: recipient.errorCode,
        providerCode: recipient.providerCode,
        errorDetail: recipient.errorDetail,
        completedAt: new Date(),
      },
    });
    await tx.zaloBulkMessage.updateMany({
      where: { recipientId: recipient.id, status: 'PENDING' },
      data: { status: 'SKIPPED', errorCode: 'PREVIOUS_STEP_NOT_CONFIRMED' },
    });
    await tx.zaloBulkEvent.create({
      data: {
        campaignId,
        kind: 'RECIPIENT_RESULT',
        data: {
          recipientId: recipient.id,
          rowNumber: recipient.rowNumber,
          status: recipient.status,
          errorCode: recipient.errorCode,
          providerCode: recipient.providerCode,
          errorDetail: recipient.errorDetail,
          settledOnResume: true,
        },
      },
    });
  }
  return settled.size;
}
