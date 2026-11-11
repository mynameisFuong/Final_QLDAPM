import { DeliveredMessage, SeenMessage, ThreadType } from 'zca-js';
import { ZaloPersonalReceiptEvent } from './zalo-personal.connector';
import { confirmedZaloMessageId } from './zalo-send-confirmation';

/** Exact-message receipts only; never interpret a local read or a group as all-seen. */
export function normalizeZaloReceipt(
  receipt: DeliveredMessage | SeenMessage,
  selfId: string,
  context: { userId: string; connectionId: string },
  kind: 'DELIVERED' | 'SEEN',
): ZaloPersonalReceiptEvent[] {
  const data = receipt.data as unknown as Record<string, unknown>;
  const group = receipt.type === ThreadType.Group;
  const ids = (value: unknown) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.filter(
              (id): id is string =>
                typeof id === 'string' && Boolean(id) && id !== selfId,
            ),
          ),
        ]
      : [];
  const delivered = ids(data.deliveredUids);
  const seen =
    group || kind === 'DELIVERED'
      ? ids(data.seenUids)
      : typeof data.idTo === 'string' && data.idTo !== selfId
        ? [data.idTo]
        : [];
  // A USER receipt must identify exactly one peer. Never attach another
  // recipient's receipt to the first id in an ambiguous array.
  const peers = [...new Set([...delivered, ...seen])];
  if (!group && peers.length !== 1) return [];
  const threadId = group
    ? data.groupId
    : kind === 'SEEN'
      ? data.idTo
      : peers[0];
  // USER msgId may be a client id. Never join it to stored provider ids.
  const providerMessageId =
    confirmedZaloMessageId(data.realMsgId) ??
    (group ? confirmedZaloMessageId(data.msgId) : null);
  if (
    typeof threadId !== 'string' ||
    !threadId ||
    threadId === selfId ||
    typeof providerMessageId !== 'string' ||
    !providerMessageId
  )
    return [];
  const base = {
    ...context,
    threadId,
    threadType: group ? ('GROUP' as const) : ('USER' as const),
    providerMessageId,
  };
  return [
    ...(kind === 'DELIVERED' && delivered.length
      ? [{ ...base, kind: 'DELIVERED' as const, recipientIds: delivered }]
      : []),
    ...(seen.length
      ? [{ ...base, kind: 'SEEN' as const, recipientIds: seen }]
      : []),
  ];
}
