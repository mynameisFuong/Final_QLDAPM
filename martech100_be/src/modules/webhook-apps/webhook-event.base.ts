import { Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { createHmac, randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Base class for one outbound webhook event type.
 *
 * To wire up a new event, extend this class and set `eventName` — delivery
 * (finding subscribed webhooks, HMAC-signing, the HTTP POST, and isolating
 * one endpoint's failure from the rest) is handled here once, for every
 * event. Then call `.emit(userId, data)` from wherever that event actually
 * happens in the codebase.
 *
 * ```ts
 * @Injectable()
 * export class OrderCreatedWebhookEvent extends WebhookEvent<{ orderId: string; total: number }> {
 *   protected readonly eventName = 'order.created';
 *
 *   // Nest only reads DI metadata off a class's own declared constructor,
 *   // not an inherited one — so an explicit super() call is required here,
 *   // even though it does nothing but forward the two dependencies.
 *   constructor(prisma: PrismaService, http: HttpService) {
 *     super(prisma, http);
 *   }
 * }
 *
 * // elsewhere, after an order is created:
 * await this.orderCreatedWebhookEvent.emit(userId, { orderId: order.id, total: order.total });
 * ```
 *
 * Remember to add the subclass to its module's `providers` (and `imports:
 * [HttpModule]` if that module doesn't already have it) so Nest can inject it.
 */
export abstract class WebhookEvent<TData = unknown> {
  private readonly logger = new Logger(this.constructor.name);

  /** Delivered in the payload's `event` field, e.g. "order.created". */
  protected abstract readonly eventName: string;

  constructor(
    protected readonly prisma: PrismaService,
    protected readonly http: HttpService,
  ) {}

  /** Allows quota-sensitive pollers to skip remote reads when nobody listens. */
  async hasSubscribers(userId: string): Promise<boolean> {
    const apps = await this.prisma.webhookApp.findMany({
      where: {
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
      include: { webhooks: { where: { isActive: true } } },
    });
    return apps.some((app) => app.webhooks.some((webhook) => this.isSubscribed(webhook.events)));
  }

  /**
   * Delivers `data` to every active webhook, across every app the user's
   * events reach, that is subscribed to this event — a webhook with an empty
   * `events` list is subscribed to everything. Best-effort: a failing
   * endpoint is logged and skipped, this never throws.
   *
   * An app reaches the event if the user owns it, or if it belongs to an
   * organization the user is a member of: an org-scoped app sees every
   * member's events, which is what makes one team endpoint possible.
   */
  async emit(userId: string, data: TData): Promise<void> {
    const apps = await this.prisma.webhookApp.findMany({
      where: {
        OR: [{ userId }, { organization: { members: { some: { userId } } } }],
      },
      include: { webhooks: { where: { isActive: true } } },
    });

    await Promise.all(
      apps.flatMap((app) =>
        app.webhooks
          .filter((webhook) => this.isSubscribed(webhook.events))
          .map((webhook) =>
            this.deliver(webhook.id, webhook.url, app.appId, app.appSecret, data),
          ),
      ),
    );
  }

  private isSubscribed(events: unknown): boolean {
    if (!Array.isArray(events) || events.length === 0) return true;
    return events.includes(this.eventName);
  }

  private async deliver(
    webhookId: string,
    url: string,
    appId: string,
    appSecret: string,
    data: TData,
  ) {
    const body = JSON.stringify({
      id: `evt_${randomUUID()}`,
      appId,
      event: this.eventName,
      createdAt: new Date().toISOString(),
      data,
    });
    const signature = createHmac('sha256', appSecret)
      .update(body)
      .digest('hex');

    try {
      const response = await this.http.axiosRef.post(url, body, {
        timeout: 10_000,
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Event': this.eventName,
          'X-Webhook-Signature': `sha256=${signature}`,
        },
        validateStatus: () => true,
      });
      if (response.status >= 400) {
        this.logger.warn(
          `Webhook ${webhookId} replied ${response.status} for ${this.eventName}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Webhook ${webhookId} delivery failed for ${this.eventName}: ${(error as Error).message}`,
      );
    }
  }
}
