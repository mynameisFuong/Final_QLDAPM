import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { Subscription } from 'rxjs';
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

type EventData = Record<string, unknown>;

function text(data: EventData, key: string): string | undefined {
  const value = data[key];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * Turns the in-process Zalo inbox event bus into outbound webhook deliveries.
 *
 * The bus already carries every Zalo mutation for the SSE stream, so one
 * subscriber here covers all of them — no webhook calls sprinkled through the
 * sync services. Bus payloads differ per emit site, so each webhook payload is
 * rebuilt field by field to keep the published contract stable, and an event
 * missing an identifier the contract requires is dropped rather than delivered
 * half-formed.
 */
@Injectable()
export class ZaloWebhookService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ZaloWebhookService.name);
  private subscription?: Subscription;

  constructor(
    private readonly events: ZaloInboxEventsService,
    private readonly messageReceived: ZaloMessageReceivedWebhookEvent,
    private readonly messageSent: ZaloMessageSentWebhookEvent,
    private readonly messageRecalled: ZaloMessageRecalledWebhookEvent,
    private readonly reactionUpdated: ZaloReactionUpdatedWebhookEvent,
    private readonly conversationUpdated: ZaloConversationUpdatedWebhookEvent,
    private readonly connectionUpdated: ZaloConnectionUpdatedWebhookEvent,
  ) {}

  onApplicationBootstrap() {
    this.subscription = this.events.changes.subscribe((event) => {
      this.dispatch(event).catch((error: unknown) => {
        this.logger.warn(
          `Zalo webhook dispatch failed for ${event.type}: ${(error as Error).message}`,
        );
      });
    });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }

  private async dispatch(event: ZaloInboxEvent): Promise<void> {
    const { userId, data } = event;
    switch (event.type) {
      case 'message:new':
        return this.deliverMessage(userId, data);
      case 'undo':
        return this.deliverRecall(userId, data);
      case 'reaction':
        return this.deliverReaction(userId, data);
      case 'conversation:update':
        return this.conversationUpdated.emit(userId, {
          userId,
          accountId: text(data, 'accountId') ?? text(data, 'sourceAccountId'),
          conversationId: text(data, 'conversationId'),
          threadId: text(data, 'threadId'),
          threadType: text(data, 'threadType'),
        });
      case 'connection:update': {
        const status = text(data, 'status');
        if (!status) return;
        return this.connectionUpdated.emit(userId, {
          userId,
          accountId: text(data, 'sourceAccountId') ?? text(data, 'accountId'),
          connectionId: text(data, 'connectionId'),
          status,
          // RECONNECTING is not an outage — see zalo-connection-status.ts.
          usable: isZaloStatusUsable(status),
          updatedAt: text(data, 'updatedAt'),
        });
      }
      // message:update, message:status and sync:status describe how the inbox
      // UI should repaint, not a change in the conversation itself.
      default:
        return;
    }
  }

  private async deliverMessage(userId: string, data: EventData): Promise<void> {
    const accountId = text(data, 'accountId');
    const conversationId = text(data, 'conversationId');
    const threadId = text(data, 'threadId');
    const threadType = text(data, 'threadType');
    const messageId = text(data, 'messageId');
    const sentAt = text(data, 'sentAt');
    if (
      !accountId ||
      !conversationId ||
      !threadId ||
      !threadType ||
      !messageId ||
      !sentAt
    )
      return;

    const common = {
      userId,
      accountId,
      conversationId,
      threadId,
      threadType,
      messageId,
      sentAt,
    };
    if (text(data, 'direction') === 'out')
      return this.messageSent.emit(userId, common);
    return this.messageReceived.emit(userId, {
      ...common,
      receivedAt: text(data, 'receivedAt'),
    });
  }

  private async deliverRecall(userId: string, data: EventData): Promise<void> {
    const threadId = text(data, 'threadId');
    const messageId = text(data, 'messageId');
    const undoneAt = text(data, 'undoneAt');
    if (!threadId || !messageId || !undoneAt) return;
    return this.messageRecalled.emit(userId, {
      userId,
      conversationId: text(data, 'conversationId'),
      threadId,
      messageId,
      undoneAt,
    });
  }

  private async deliverReaction(
    userId: string,
    data: EventData,
  ): Promise<void> {
    const conversationId = text(data, 'conversationId');
    const messageId = text(data, 'messageId');
    const senderId = text(data, 'senderId');
    if (!conversationId || !messageId || !senderId) return;
    return this.reactionUpdated.emit(userId, {
      userId,
      conversationId,
      messageId,
      senderId,
      // An empty icon is a removal, so read it directly instead of via text().
      icon: typeof data.icon === 'string' ? data.icon : '',
    });
  }
}
