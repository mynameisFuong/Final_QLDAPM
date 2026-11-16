import { ThreadType, SeenMessage, DeliveredMessage } from 'zca-js';
import { normalizeZaloReceipt } from './zalo-receipt';
const context = { userId: 'owner', connectionId: 'session' };
describe('zca-js 2.2.0 receipts', () => {
  it('does not guess a USER provider id from a client id', () => {
    expect(
      normalizeZaloReceipt(
        {
          type: ThreadType.User,
          data: { idTo: 'peer', msgId: 'client', realMsgId: '' },
        } as SeenMessage,
        'self',
        context,
        'SEEN',
      ),
    ).toEqual([]);
  });
  it('maps explicit USER seen recipients without a delivered recipient and ignores ambiguity', () => {
    const receipt = {
      type: ThreadType.User,
      data: {
        realMsgId: 'server',
        msgId: 'm',
        deliveredUids: [],
        seenUids: ['peer'],
      },
    } as unknown as DeliveredMessage;
    expect(normalizeZaloReceipt(receipt, 'self', context, 'DELIVERED')).toEqual(
      [
        {
          ...context,
          threadId: 'peer',
          threadType: 'USER',
          providerMessageId: 'server',
          recipientIds: ['peer'],
          kind: 'SEEN',
        },
      ],
    );
    expect(
      normalizeZaloReceipt(
        {
          ...receipt,
          data: { ...receipt.data, deliveredUids: ['other'] },
        } as DeliveredMessage,
        'self',
        context,
        'DELIVERED',
      ),
    ).toEqual([]);
  });
  it('maps USER seen exact realMsgId and never own/local seen', () => {
    const event = {
      type: ThreadType.User,
      data: { idTo: 'peer', msgId: 'client', realMsgId: 'server' },
    } as SeenMessage;
    expect(normalizeZaloReceipt(event, 'self', context, 'SEEN')).toEqual([
      {
        ...context,
        threadId: 'peer',
        threadType: 'USER',
        providerMessageId: 'server',
        recipientIds: ['peer'],
        kind: 'SEEN',
      },
    ]);
    expect(
      normalizeZaloReceipt(
        { ...event, data: { ...event.data, idTo: 'self' } } as SeenMessage,
        'self',
        context,
        'SEEN',
      ),
    ).toEqual([]);
  });
  it('uses explicit recipient arrays; ignores numeric seen flag and retains mixed group recipients', () => {
    const receipt = {
      type: ThreadType.Group,
      isSelf: true,
      data: {
        groupId: 'group',
        msgId: 'm',
        deliveredUids: ['self', 'peer', 'peer'],
        seenUids: ['self', 'another'],
        seen: 1,
      },
    } as unknown as DeliveredMessage;
    expect(normalizeZaloReceipt(receipt, 'self', context, 'DELIVERED')).toEqual(
      [
        {
          ...context,
          threadId: 'group',
          threadType: 'GROUP',
          providerMessageId: 'm',
          recipientIds: ['peer'],
          kind: 'DELIVERED',
        },
        {
          ...context,
          threadId: 'group',
          threadType: 'GROUP',
          providerMessageId: 'm',
          recipientIds: ['another'],
          kind: 'SEEN',
        },
      ],
    );
    expect(
      normalizeZaloReceipt(
        {
          ...receipt,
          data: { ...receipt.data, seenUids: [], deliveredUids: [] },
        } as DeliveredMessage,
        'self',
        context,
        'DELIVERED',
      ),
    ).toEqual([]);
  });
  it('ignores malformed IDs and filters own receipt from a USER delivery', () => {
    const receipt = {
      type: ThreadType.User,
      data: {
        msgId: 'm',
        realMsgId: 'server',
        deliveredUids: ['self', 'peer'],
        seenUids: [],
      },
    } as unknown as DeliveredMessage;
    expect(
      normalizeZaloReceipt(receipt, 'self', context, 'DELIVERED')[0],
    ).toMatchObject({
      threadId: 'peer',
      recipientIds: ['peer'],
      kind: 'DELIVERED',
    });
    expect(
      normalizeZaloReceipt(
        {
          ...receipt,
          data: { ...receipt.data, msgId: '', realMsgId: '' },
        } as DeliveredMessage,
        'self',
        context,
        'DELIVERED',
      ),
    ).toEqual([]);
  });
});
