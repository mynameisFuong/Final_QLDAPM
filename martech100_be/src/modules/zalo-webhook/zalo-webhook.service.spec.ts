import { Subject } from 'rxjs';
import {
  ZaloInboxEvent,
  ZaloInboxEventsService,
} from '../zalo-inbox/zalo-inbox-events.service';
import { ZaloConnectionUpdatedWebhookEvent } from '../webhook-apps/events/zalo-connection-updated.webhook-event';
import { ZaloConversationUpdatedWebhookEvent } from '../webhook-apps/events/zalo-conversation-updated.webhook-event';
import { ZaloMessageRecalledWebhookEvent } from '../webhook-apps/events/zalo-message-recalled.webhook-event';
import { ZaloMessageReceivedWebhookEvent } from '../webhook-apps/events/zalo-message-received.webhook-event';
import { ZaloMessageSentWebhookEvent } from '../webhook-apps/events/zalo-message-sent.webhook-event';
import { ZaloReactionUpdatedWebhookEvent } from '../webhook-apps/events/zalo-reaction-updated.webhook-event';
import { ZaloWebhookService } from './zalo-webhook.service';

const MESSAGE = {
  accountId: 'account-a',
  conversationId: 'conversation-a',
  threadId: 'thread-a',
  threadType: 'User',
  messageId: 'message-a',
  sentAt: '2026-10-22T03:00:00.000Z',
};

function setup() {
  const changes = new Subject<ZaloInboxEvent>();
  const webhooks = {
    messageReceived: { emit: jest.fn() },
    messageSent: { emit: jest.fn() },
    messageRecalled: { emit: jest.fn() },
    reactionUpdated: { emit: jest.fn() },
    conversationUpdated: { emit: jest.fn() },
    connectionUpdated: { emit: jest.fn() },
  };
  const service = new ZaloWebhookService(
    { changes } as unknown as ZaloInboxEventsService,
    webhooks.messageReceived as unknown as ZaloMessageReceivedWebhookEvent,
    webhooks.messageSent as unknown as ZaloMessageSentWebhookEvent,
    webhooks.messageRecalled as unknown as ZaloMessageRecalledWebhookEvent,
    webhooks.reactionUpdated as unknown as ZaloReactionUpdatedWebhookEvent,
    webhooks.conversationUpdated as unknown as ZaloConversationUpdatedWebhookEvent,
    webhooks.connectionUpdated as unknown as ZaloConnectionUpdatedWebhookEvent,
  );
  service.onApplicationBootstrap();
  return { changes, webhooks, service };
}

describe('ZaloWebhookService', () => {
  it('delivers an incoming message as received, not sent', () => {
    const { changes, webhooks } = setup();

    changes.next({
      userId: 'user-a',
      type: 'message:new',
      data: { ...MESSAGE, direction: 'in', receivedAt: MESSAGE.sentAt },
    });

    expect(webhooks.messageReceived.emit).toHaveBeenCalledWith('user-a', {
      userId: 'user-a',
      ...MESSAGE,
      receivedAt: MESSAGE.sentAt,
    });
    expect(webhooks.messageSent.emit).not.toHaveBeenCalled();
  });

  it('delivers our own send as sent', () => {
    const { changes, webhooks } = setup();

    changes.next({
      userId: 'user-a',
      type: 'message:new',
      data: { ...MESSAGE, direction: 'out' },
    });

    expect(webhooks.messageSent.emit).toHaveBeenCalledWith('user-a', {
      userId: 'user-a',
      ...MESSAGE,
    });
    expect(webhooks.messageReceived.emit).not.toHaveBeenCalled();
  });

  it('drops a message event missing an identifier the payload promises', () => {
    const { changes, webhooks } = setup();

    changes.next({
      userId: 'user-a',
      type: 'message:new',
      data: { ...MESSAGE, messageId: undefined },
    });

    expect(webhooks.messageReceived.emit).not.toHaveBeenCalled();
    expect(webhooks.messageSent.emit).not.toHaveBeenCalled();
  });

  it('keeps an empty reaction icon, which means the reaction was removed', () => {
    const { changes, webhooks } = setup();

    changes.next({
      userId: 'user-a',
      type: 'reaction',
      data: {
        conversationId: 'conversation-a',
        messageId: 'message-a',
        senderId: 'sender-a',
        icon: '',
      },
    });

    expect(webhooks.reactionUpdated.emit).toHaveBeenCalledWith('user-a', {
      userId: 'user-a',
      conversationId: 'conversation-a',
      messageId: 'message-a',
      senderId: 'sender-a',
      icon: '',
    });
  });

  it('reads the connection account id from sourceAccountId', () => {
    const { changes, webhooks } = setup();

    changes.next({
      userId: 'user-a',
      type: 'connection:update',
      data: {
        sourceAccountId: 'account-a',
        connectionId: 'connection-a',
        status: 'RECONNECTING',
        updatedAt: MESSAGE.sentAt,
      },
    });

    expect(webhooks.connectionUpdated.emit).toHaveBeenCalledWith('user-a', {
      userId: 'user-a',
      accountId: 'account-a',
      connectionId: 'connection-a',
      status: 'RECONNECTING',
      // A relogin in flight is not an outage — consumers must not treat it
      // as one. See `zalo-connection-status.ts`.
      usable: true,
      updatedAt: MESSAGE.sentAt,
    });
  });

  it('ignores bus events that only tell the inbox UI to repaint', () => {
    const { changes, webhooks } = setup();

    changes.next({ userId: 'user-a', type: 'message:status', data: {} });
    changes.next({ userId: 'user-a', type: 'sync:status', data: {} });
    changes.next({ userId: 'user-a', type: 'message:update', data: {} });

    for (const webhook of Object.values(webhooks))
      expect(webhook.emit).not.toHaveBeenCalled();
  });

  it('stops delivering once destroyed', () => {
    const { changes, webhooks, service } = setup();

    service.onModuleDestroy();
    changes.next({
      userId: 'user-a',
      type: 'message:new',
      data: { ...MESSAGE, direction: 'out' },
    });

    expect(webhooks.messageSent.emit).not.toHaveBeenCalled();
  });
});
