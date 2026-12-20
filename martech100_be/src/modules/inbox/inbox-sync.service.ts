import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { assertLocalDemoDatabase } from '../../common/local-demo-database';
import { FacebookPage, PageLinkStatus, Prisma } from '@prisma/client';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  FbConversationThread,
  FbGraphService,
} from '../fb-graph/fb-graph.service';
import { mapWithConcurrency } from '../insights/insights.util';
import { CrmAccessService } from '../crm/crm-access.service';
import { InboxAttachmentStorageService } from './inbox-attachment-storage.service';
import { InboxEventsService } from './inbox-events.service';
import {
  FbWebhookMessagingEvent,
  FbWebhookPayload,
} from './inbox-webhook.types';
import {
  MessageAttachmentRecord,
  MessageAttachmentType,
  mapFacebookWebhookAttachments,
} from './message-attachment';
import { FacebookMessageSentWebhookEvent } from '../webhook-apps/events/facebook-message-sent.webhook-event';
import { FacebookMessageReceivedWebhookEvent } from '../webhook-apps/events/facebook-message-received.webhook-event';
import { I18nContext } from 'nestjs-i18n';
import { SimulateInboxReplyDto } from './dto/send-inbox-message.dto';

/** Messages pulled per thread when refreshing a single stale conversation. */
const MESSAGES_PER_REFRESH = 50;

const ALLOWED_LINK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'business.facebook.com',
  'm.facebook.com',
]);

type AttachmentKind = 'image' | 'video' | 'audio' | 'file';

/** Conversation-list/notification preview text for an attachment-only message. */
const ATTACHMENT_PREVIEW_LABEL: Record<MessageAttachmentType, string> = {
  image: '[Hình ảnh]',
  video: '[Video]',
  file: '[Tệp đính kèm]',
  sticker: '[Sticker]',
  audio: '[Tin nhắn thoại]',
};

function attachmentsPreviewText(
  attachments: MessageAttachmentRecord[] | null,
): string | null {
  if (!attachments?.length) return null;
  if (attachments.length === 1)
    return ATTACHMENT_PREVIEW_LABEL[attachments[0].type];
  return `[${attachments.length} tệp đính kèm]`;
}

/**
 * Maps a MIME type onto Facebook's attachment type, which decides how
 * Messenger renders it — get this wrong and a photo arrives as a download
 * link. Anything unrecognised is a plain file, which always renders.
 */
function attachmentKind(contentType: string): AttachmentKind {
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('video/')) return 'video';
  if (contentType.startsWith('audio/')) return 'audio';
  return 'file';
}

/** Drops anything that isn't a plain facebook.com link — defends the stored `link` against an untrusted Graph field. */
function normalizeFacebookLink(link?: string): string | null {
  if (!link) return null;
  try {
    const url = new URL(link, 'https://www.facebook.com');
    return ALLOWED_LINK_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

export interface PageSyncOutcome {
  pageId: string;
  status: 'ok' | 'failed';
  conversations: number;
  messages: number;
  error?: string;
}

/**
 * Pulls Messenger conversations + their messages into our own tables
 * (`customers`, `conversations`, `messages`), so the inbox UI reads the
 * database instead of calling the Graph API live on every page view.
 *
 * Mirrors `InsightsSyncService`'s shape (bounded concurrency, never throws
 * per-page, reuses the page's already-stored, already-decryptable token) but
 * is its own service since it writes CRM tables, not insight tables.
 */
@Injectable()
export class InboxSyncService {
  private readonly logger = new Logger(InboxSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fbGraph: FbGraphService,
    private readonly tokenEncryption: TokenEncryptionService,
    private readonly notifications: NotificationsService,
    private readonly events: InboxEventsService,
    private readonly attachmentStorage: InboxAttachmentStorageService,
    private readonly crmAccess: CrmAccessService,
    private readonly messageSentWebhook: FacebookMessageSentWebhookEvent,
    private readonly messageReceivedWebhook: FacebookMessageReceivedWebhookEvent,
  ) {}

  async syncPages(pageIds?: string[]) {
    const pages = await this.prisma.facebookPage.findMany({
      where: {
        isActive: true,
        linkStatus: PageLinkStatus.LINKED,
        pageAccessToken: { not: null },
        ...(pageIds?.length ? { id: { in: pageIds } } : {}),
      },
    });

    const results = await mapWithConcurrency(pages, 3, (page) =>
      this.syncPage(page),
    );

    return {
      pagesSynced: results.filter((r) => r.status === 'ok').length,
      conversationsSynced: results.reduce((t, r) => t + r.conversations, 0),
      messagesSynced: results.reduce((t, r) => t + r.messages, 0),
      failures: results.filter((r) => r.status === 'failed'),
    };
  }

  private async syncPage(page: FacebookPage): Promise<PageSyncOutcome> {
    if (!page.pageAccessToken) {
      return {
        pageId: page.pageId,
        status: 'failed',
        conversations: 0,
        messages: 0,
        error: 'Page chưa liên kết.',
      };
    }

    try {
      const accessToken = this.tokenEncryption.decrypt(page.pageAccessToken);

      // Best-effort: configuring the callback URL in the App Dashboard only
      // verifies the app-level webhook — each Page must separately opt in,
      // or Facebook never pushes it any realtime events. A failure here
      // (e.g. missing `pages_messaging` permission) shouldn't fail the rest
      // of the sync, which still works via polling.
      await this.fbGraph
        .subscribePageWebhook(page.pageId, accessToken)
        .catch((error: unknown) => {
          this.logger.warn(
            `Webhook subscribe failed for page ${page.pageId}: ${error instanceof Error ? error.message : error}`,
          );
        });

      const threads = await this.fbGraph.getConversationsWithMessages(
        page.pageId,
        accessToken,
        100,
      );

      let conversationsSynced = 0;
      let messagesSynced = 0;

      for (const thread of threads) {
        const written = await this.upsertThread(page, thread);
        if (written) {
          conversationsSynced += 1;
          messagesSynced += written.messages;
        }
      }

      return {
        pageId: page.pageId,
        status: 'ok',
        conversations: conversationsSynced,
        messages: messagesSynced,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Inbox sync failed for page ${page.pageId}: ${message}`);
      return {
        pageId: page.pageId,
        status: 'failed',
        conversations: 0,
        messages: 0,
        error: message,
      };
    }
  }

  /**
   * Re-pulls ONE conversation from Facebook and writes it if it changed —
   * the on-demand counterpart to the full `syncPages` pass, for a thread
   * nobody has replied to in 24h+ (the most likely to have drifted: the
   * webhook delivers in realtime, but a dropped delivery or a webhook
   * subscription that briefly lapsed would otherwise go unnoticed until the
   * next nightly sync). Called when the agent opens the thread, so the Graph
   * API cost is one call per thread actually looked at, not every thread on
   * every page.
   */
  async refreshConversation(threadId: string): Promise<{ updated: boolean }> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: threadId },
      include: { page: true, customer: true },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.conversationNotFound'),
      );
    }
    if (!conversation.page.pageAccessToken) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.pageNotLinked'),
      );
    }

    const accessToken = this.tokenEncryption.decrypt(
      conversation.page.pageAccessToken,
    );

    const thread = conversation.fbConversationId
      ? await this.fbGraph.getConversationById(
          conversation.fbConversationId,
          accessToken,
          MESSAGES_PER_REFRESH,
        )
      : await this.findThreadByParticipant(
          conversation.page.pageId,
          accessToken,
          conversation.customer.fbUserId,
        );
    if (!thread) {
      return { updated: false };
    }

    const previousLastMessage = conversation.lastMessage;
    const previousMessageCount = await this.prisma.message.count({
      where: { conversationId: conversation.id },
    });

    const written = await this.upsertThread(conversation.page, thread);
    if (!written) {
      return { updated: false };
    }

    const latestMessage = thread.messages?.data?.[0]?.message?.trim() || null;
    const updated =
      latestMessage !== previousLastMessage ||
      written.messages !== previousMessageCount;

    return { updated };
  }

  /**
   * Fallback for `refreshConversation` when the thread has no stored
   * Facebook conversation id yet (one only ever seen via the webhook, which
   * never carries it) — looks it up by the customer's PSID instead. Costs
   * one Graph call per page thread, same as the full sync, but only runs
   * for this one edge case rather than on every refresh.
   */
  private async findThreadByParticipant(
    pageId: string,
    accessToken: string,
    customerFbId: string,
  ): Promise<FbConversationThread | undefined> {
    const threads = await this.fbGraph.getConversationsWithMessages(
      pageId,
      accessToken,
      100,
    );
    return threads.find((thread) =>
      thread.participants?.data?.some(
        (participant) => participant.id === customerFbId,
      ),
    );
  }

  private async upsertThread(
    page: FacebookPage,
    thread: FbConversationThread,
  ): Promise<{ messages: number } | null> {
    const participants = thread.participants?.data ?? [];
    const customerParticipant =
      participants.find((participant) => participant.id !== page.pageId) ??
      participants[0];
    // Nothing to attribute this thread to — skip rather than store an orphan.
    if (!customerParticipant?.id) return null;

    const customer = await this.prisma.customer.upsert({
      where: {
        pageId_fbUserId: {
          pageId: page.id,
          fbUserId: customerParticipant.id,
        },
      },
      create: {
        pageId: page.id,
        fbUserId: customerParticipant.id,
        name: customerParticipant.name ?? null,
      },
      update: customerParticipant.name
        ? { name: customerParticipant.name }
        : {},
    });

    // The `messages` edge comes back newest-first (Facebook's default, same
    // as the Messenger inbox UI), so index 0 — not the last element — is the
    // most recent message.
    const messages = thread.messages?.data ?? [];
    const latestMessage = messages[0];
    const lastMessage = latestMessage?.message?.trim() || null;
    const lastMessageFromPage = latestMessage?.from?.id === page.pageId;

    const conversation = await this.prisma.conversation.upsert({
      where: { customerId: customer.id },
      create: {
        customerId: customer.id,
        pageId: page.id,
        fbConversationId: thread.id,
        link: normalizeFacebookLink(thread.link),
        lastMessage,
        lastMessageFromPage,
        unreadCount: thread.unread_count ?? 0,
        updatedAt: thread.updated_time
          ? new Date(thread.updated_time)
          : undefined,
      },
      update: {
        fbConversationId: thread.id,
        link: normalizeFacebookLink(thread.link),
        lastMessage,
        lastMessageFromPage,
        unreadCount: thread.unread_count ?? 0,
        updatedAt: thread.updated_time
          ? new Date(thread.updated_time)
          : undefined,
      },
    });

    let messagesSynced = 0;
    for (const message of messages) {
      if (!message.id) continue;
      await this.prisma.message.upsert({
        where: { fbMessageId: message.id },
        create: {
          fbMessageId: message.id,
          conversationId: conversation.id,
          senderFbId: message.from?.id ?? null,
          senderName: message.from?.name ?? null,
          isFromPage: message.from?.id === page.pageId,
          body: message.message?.trim() || null,
          sentAt: message.created_time
            ? new Date(message.created_time)
            : new Date(),
        },
        update: {},
      });
      messagesSynced += 1;
    }

    return { messages: messagesSynced };
  }

  /** Writes into the local comparison database without provider calls or webhooks. */
  async simulateDemoReply(userId: string, dto: SimulateInboxReplyDto) {
    assertLocalDemoDatabase('FB_INBOX_LOCAL_DEMO_REPLIES');

    const thread = await this.prisma.conversation.findFirst({
      where: {
        id: dto.threadId,
        page: { isActive: true, pageAccessToken: null },
      },
      select: {
        id: true,
        page: { select: { pageId: true, pageName: true } },
        customer: { select: { fbUserId: true } },
      },
    });
    if (!thread) throw new NotFoundException();
    const page = /^local-facebook-inbox-demo-v1:([^:]+):page-\d+$/.exec(
      thread.page.pageId,
    );
    const peer = /^local-facebook-inbox-demo-v1:([^:]+):peer-\d+$/.exec(
      thread.customer.fbUserId,
    );
    if (!page || !peer || page[1] !== peer[1]) throw new NotFoundException();
    await this.crmAccess.assertFacebookReply(userId, thread.page.pageId);
    const body = dto.message.trim();
    if (!body) throw new BadRequestException();

    const fbMessageId = `local-demo-reply:${userId}:${dto.requestId}`;
    const result = await this.prisma.$transaction(async (tx) => {
      const sentAt = new Date();
      const { count } = await tx.message.createMany({
        data: {
          fbMessageId,
          conversationId: thread.id,
          body,
          sentAt,
          senderFbId: thread.page.pageId,
          senderName: thread.page.pageName,
          isFromPage: true,
        },
        skipDuplicates: true,
      });
      const message = await tx.message.findUniqueOrThrow({
        where: { fbMessageId },
      });
      if (message.conversationId !== thread.id || message.body !== body)
        throw new ConflictException({ error: 'IDEMPOTENCY_PAYLOAD_MISMATCH' });
      if (count) {
        await tx.conversation.updateMany({
          where: { id: thread.id, updatedAt: { lte: sentAt } },
          data: {
            updatedAt: sentAt,
            lastMessage: body,
            lastMessageFromPage: true,
          },
        });
      }
      return { message, created: count > 0 };
    });
    if (result.created) this.events.emitConversationChanged(thread.id);
    return {
      status: 'SIMULATED',
      threadId: thread.id,
      requestId: dto.requestId,
      messageId: result.message.fbMessageId,
      message: body,
      createdTime: result.message.sentAt.toISOString(),
    };
  }

  async assertKnownFacebookThread(pageId: string, recipientId: string) {
    const thread = await this.prisma.conversation.findFirst({
      where: {
        customer: { fbUserId: recipientId, page: { pageId, isActive: true } },
      },
      select: { id: true },
    });
    if (!thread) throw new NotFoundException();
  }

  /**
   * Sends replies through Facebook and persists them if the thread was synced.
   * Files and the optional caption are sent in order as separate messages.
   */
  async sendMessage(
    userId: string,
    pageId: string,
    recipientId: string,
    text: string,
    attachments?: Array<{
      buffer: Buffer;
      filename: string;
      contentType: string;
    }>,
    onProviderConfirmed?: (
      result: Array<{
        id: string;
        message: string | null;
        attachments: MessageAttachmentRecord[];
        createdTime: string;
        from: { id: string; name: string };
        isFromPage: boolean;
      }>,
    ) => Promise<void>,
  ) {
    const page = await this.prisma.facebookPage.findFirst({
      where: { pageId },
    });
    if (!page?.pageAccessToken) {
      throw new NotFoundException(
        I18nContext.current()!.t('inbox.pageNotFoundOrNotLinked'),
      );
    }
    if (!page.isActive) {
      throw new ForbiddenException(
        I18nContext.current()!.t('facebook.pageDisabled'),
      );
    }

    const accessToken = this.tokenEncryption.decrypt(page.pageAccessToken);

    const sent: Array<{
      fbMessageId: string;
      body: string | null;
      attachments: MessageAttachmentRecord[] | null;
    }> = [];

    for (const attachment of attachments ?? []) {
      const kind = attachmentKind(attachment.contentType);
      const [result, stored] = await Promise.all([
        this.fbGraph.sendAttachment(accessToken, recipientId, attachment, kind),
        this.attachmentStorage.save(attachment),
      ]);
      const fbMessageId = result.message_id ?? `local-${randomUUID()}`;
      sent.push({
        fbMessageId,
        body: null,
        attachments: [
          {
            id: fbMessageId,
            type: kind,
            url: stored.url,
            name: attachment.filename,
            mimeType: attachment.contentType,
            size: attachment.buffer.byteLength,
          },
        ],
      });
    }

    if (text) {
      const result = await this.fbGraph.sendMessage(
        accessToken,
        recipientId,
        text,
      );
      if (onProviderConfirmed && !result.message_id)
        throw new Error('Missing Facebook message ID');
      sent.push({
        fbMessageId: result.message_id ?? `local-${randomUUID()}`,
        body: text,
        attachments: null,
      });
    }

    const sentAt = new Date();
    const messages = sent.map((item) => ({
      id: item.fbMessageId,
      message: item.body,
      attachments: item.attachments ?? [],
      createdTime: sentAt.toISOString(),
      from: { id: page.pageId, name: page.pageName },
      isFromPage: true,
    }));
    await onProviderConfirmed?.(messages);

    const customer = await this.prisma.customer.findUnique({
      where: { pageId_fbUserId: { pageId: page.id, fbUserId: recipientId } },
    });
    const conversation = customer
      ? await this.prisma.conversation.findUnique({
          where: { customerId: customer.id },
        })
      : null;

    if (conversation) {
      for (const item of sent) {
        const data = {
          fbMessageId: item.fbMessageId,
          conversationId: conversation.id,
          senderFbId: page.pageId,
          senderName: page.pageName,
          isFromPage: true,
          body: item.body,
          attachments: (item.attachments ?? undefined) as
            Prisma.InputJsonValue | undefined,
          sentAt,
        };
        if (onProviderConfirmed) {
          await this.prisma.message.upsert({
            where: { fbMessageId: item.fbMessageId },
            create: data,
            update: {},
          });
        } else {
          await this.prisma.message.create({ data });
        }
      }
      const last = sent[sent.length - 1];
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          lastMessage: last.body ?? attachmentsPreviewText(last.attachments),
          lastMessageFromPage: true,
          updatedAt: sentAt,
        },
      });
      this.events.emitConversationChanged(conversation.id);
    }

    await Promise.all(
      sent.map((item) =>
        this.messageSentWebhook.emit(userId, {
          pageId,
          recipientId,
          messageId: item.fbMessageId,
          text: item.body ?? undefined,
        }),
      ),
    );

    return messages;
  }

  // -----------------------------------------------------------------------
  // Realtime webhook
  // -----------------------------------------------------------------------

  /**
   * Persists every `message` event in a Messenger webhook payload — pushed
   * by Facebook the moment a message is sent, so the inbox stays current
   * without polling. Needs no Graph API call of its own: the payload already
   * carries everything but the customer's display name (backfilled by the
   * next full sync).
   */
  async handleWebhookEvent(payload: FbWebhookPayload): Promise<void> {
    if (payload.object !== 'page') return;

    for (const entry of payload.entry ?? []) {
      for (const event of entry.messaging ?? []) {
        try {
          await this.handleIncomingMessage(event);
        } catch (error) {
          this.logger.warn(
            `Failed to persist webhook message: ${error instanceof Error ? error.message : error}`,
          );
        }
      }
    }
  }

  private async handleIncomingMessage(
    event: FbWebhookMessagingEvent,
  ): Promise<void> {
    const mid = event.message?.mid;
    if (!mid) return; // delivery/read receipts etc. — nothing to persist.

    // Facebook explicitly documents that a webhook event can be redelivered
    // (retries, at-least-once delivery) — the `message.upsert` below already
    // makes storing the message itself safe against that, but everything
    // AFTER it was not: a redelivery used to increment the conversation's
    // unreadCount again and re-fire the new-message notification/outbound
    // webhook for a message the team had already been told about once. Bail
    // out up front once we know this mid was already processed, so a
    // redelivery is a true no-op rather than a second round of side effects
    // for the same message (this is also what made a sticker/image attachment
    // — never persisted synchronously, only via this echo — appear to "land
    // twice": a redelivered echo re-triggering the realtime refresh pipeline).
    const existing = await this.prisma.message.findUnique({
      where: { fbMessageId: mid },
      select: { id: true },
    });
    if (existing) return;

    const isEcho = event.message?.is_echo === true;
    // Echo: the Page sent it (via us or Facebook's own Inbox), so sender IS
    // the Page. Otherwise the customer sent it, to the Page.
    const pageFbId = isEcho ? event.sender?.id : event.recipient?.id;
    const customerFbId = isEcho ? event.recipient?.id : event.sender?.id;
    if (!pageFbId || !customerFbId) return;

    const page = await this.prisma.facebookPage.findFirst({
      where: { pageId: pageFbId },
    });
    // A Page Facebook pushes events for but that we don't manage — ignore.
    if (!page) return;

    const customer = await this.prisma.customer.upsert({
      where: { pageId_fbUserId: { pageId: page.id, fbUserId: customerFbId } },
      create: { pageId: page.id, fbUserId: customerFbId },
      update: {},
    });

    const sentAt = event.timestamp ? new Date(event.timestamp) : new Date();
    const text = event.message?.text?.trim() || null;
    const attachments = mapFacebookWebhookAttachments(
      mid,
      event.message?.attachments,
    );
    const lastMessagePreview = text ?? attachmentsPreviewText(attachments);

    const conversation = await this.prisma.conversation.upsert({
      where: { customerId: customer.id },
      create: {
        customerId: customer.id,
        pageId: page.id,
        lastMessage: lastMessagePreview,
        lastMessageFromPage: isEcho,
        unreadCount: isEcho ? 0 : 1,
        updatedAt: sentAt,
      },
      update: {
        lastMessage: lastMessagePreview,
        lastMessageFromPage: isEcho,
        unreadCount: isEcho ? 0 : { increment: 1 },
        updatedAt: sentAt,
      },
    });

    await this.prisma.message.upsert({
      where: { fbMessageId: mid },
      create: {
        fbMessageId: mid,
        conversationId: conversation.id,
        senderFbId: isEcho ? page.pageId : customerFbId,
        senderName: isEcho ? page.pageName : null,
        isFromPage: isEcho,
        body: text,
        attachments: (attachments ?? undefined) as
          Prisma.InputJsonValue | undefined,
        sentAt,
      },
      update: {},
    });

    // Pushes the change to every open inbox tab (see GET /inbox/stream) so
    // it shows up the instant Facebook delivers it, with no poll delay.
    this.events.emitConversationChanged(conversation.id);

    // A customer message is news to the team — but only to whoever
    // actually has `canView` on this Page (same gate CrmAccessService.scope()
    // filters the inbox list by): notifying everyone regardless left users
    // without access tapping a notification into a conversation the inbox
    // then hides, since the two were never checking the same thing.
    // `upsertUnread` keeps a webhook redelivery (or a burst of messages
    // before anyone reads them) to one notification per conversation
    // instead of spamming the bell.
    if (!isEcho) {
      const recipients = await this.resolveMessageRecipients(page.pageId);
      await Promise.all([
        this.notifyNewMessage(
          recipients,
          conversation.id,
          customer.name,
          page.pageName,
          lastMessagePreview,
        ),
        ...recipients.map((userId) =>
          this.messageReceivedWebhook.emit(userId, {
            pageId: page.pageId,
            senderId: customerFbId,
            conversationId: conversation.id,
            messageId: mid,
            text: text ?? undefined,
          }),
        ),
      ]);
    }
  }

  /**
   * Who should hear about a new customer message on this Page — whoever has
   * `canView` on it, plus an admin who owns the Facebook connection that
   * surfaced it (same visibility rule `CrmAccessService.scope()` uses for
   * the inbox list). Shared between in-app notifications and the
   * `facebook.message.received` webhook so both reach the same audience.
   */
  private async resolveMessageRecipients(
    facebookPageId: string,
  ): Promise<string[]> {
    const [permissions, connections] = await Promise.all([
      this.prisma.userPagePermission.findMany({
        where: { canView: true, page: { facebookPageId } },
        select: { userId: true },
      }),
      // Whoever linked this Page with their own Facebook connection sees its
      // inbox this way too, but (CrmAccessService.scope()) only when they're
      // an admin — a plain member needs the same canView grant as anyone
      // else, so only an admin connection owner gets notified from here.
      this.prisma.facebookPageAccessConnection.findMany({
        where: {
          status: { not: 'REVOKED' },
          page: { facebookPageId },
          connection: { status: 'ACTIVE' },
        },
        select: { connection: { select: { userId: true } } },
      }),
    ]);
    const connectionOwnerIds = Array.from(
      new Set(connections.map((c) => c.connection.userId)),
    );
    const adminConnectionOwnerIds = (
      await Promise.all(
        connectionOwnerIds.map(async (userId) => ({
          userId,
          admin: await this.crmAccess.isAdmin(userId),
        })),
      )
    )
      .filter((entry) => entry.admin)
      .map((entry) => entry.userId);
    return Array.from(
      new Set([
        ...permissions.map((p) => p.userId),
        ...adminConnectionOwnerIds,
      ]),
    );
  }

  private async notifyNewMessage(
    recipients: string[],
    conversationId: string,
    customerName: string | null,
    pageName: string,
    text: string | null,
  ): Promise<void> {
    if (recipients.length === 0) return;

    const title = customerName ?? `Khách hàng mới — ${pageName}`;
    const body = text || '[Đã gửi tệp đính kèm]';
    await Promise.all(
      recipients.map((userId) =>
        this.notifications.upsertUnread({
          userId,
          type: 'INBOX_MESSAGE',
          dedupeKey: conversationId,
          title,
          body,
          link: `/workspace/facebook/inbox?conversation=${conversationId}`,
          data: { source: 'FACEBOOK', conversationId },
        }),
      ),
    );
  }
}
