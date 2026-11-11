import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  MessageEvent,
  Param,
  Patch,
  Post,
  Query,
  Res,
  Sse,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
  Optional,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Observable, interval, map, merge, concatMap, filter } from 'rxjs';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { CrmAccessService } from '../crm/crm-access.service';
import { EmployeePerformanceRecorder } from '../crm/employee-performance-recorder.service';
import { ListConversationsDto } from './dto/list-conversations.dto';
import { ListOlderMessagesDto } from './dto/list-older-messages.dto';
import { PinConversationDto } from './dto/pin-conversation.dto';
import { SendInboxMessageDto } from './dto/send-inbox-message.dto';
import { SyncInboxDto } from './dto/sync-inbox.dto';
import { InboxAttachmentStorageService } from './inbox-attachment-storage.service';
import { InboxEventsService } from './inbox-events.service';
import { InboxQueryService } from './inbox-query.service';
import { InboxSyncService } from './inbox-sync.service';
import { I18nContext } from 'nestjs-i18n';

/** Keeps the SSE connection alive through proxies/load balancers that drop an idle stream. */
const HEARTBEAT_MS = 25_000;

/**
 * Facebook's own Send API limit for an attachment is 25 MB; rejecting larger
 * files here turns a confusing Graph error into a clear one.
 */
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** One Send API call per file, sequentially — keep a single message's attachment count sane. */
const MAX_ATTACHMENTS_PER_MESSAGE = 10;

/**
 * The fields multer puts on an in-memory upload. Declared here rather than
 * pulling in @types/multer for three properties.
 */
interface UploadedAttachment {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

/** Protected by the global JwtAuthGuard and per-user Page access checks. */
@Controller('inbox')
export class InboxController {
  private readonly logger = new Logger(InboxController.name);

  constructor(
    private readonly queryService: InboxQueryService,
    private readonly syncService: InboxSyncService,
    private readonly events: InboxEventsService,
    private readonly access: CrmAccessService,
    private readonly attachments: InboxAttachmentStorageService,
    @Optional() private readonly performance?: EmployeePerformanceRecorder,
  ) {}

  /** Every synced conversation, read from the database; `?onlyUnanswered=true` narrows to threads waiting on a reply. */
  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListConversationsDto,
  ) {
    return this.queryService.listConversations(user.id, {
      onlyUnanswered: query.onlyUnanswered,
    });
  }

  /**
   * Server-Sent Events stream: fires `{ conversationId }` the instant a
   * message is persisted (webhook-pushed or an operator's own reply), so the
   * frontend can refresh the inbox in realtime instead of polling. A
   * heartbeat comment keeps proxies from closing the connection as idle.
   */
  @Sse('stream')
  stream(@CurrentUser() user: AuthenticatedUser): Observable<MessageEvent> {
    const changes$ = this.events.stream.pipe(
      concatMap((event) =>
        this.access
          .canViewFacebookConversation(user.id, event.conversationId)
          .then((allowed) => (allowed ? event : null))
          .catch((error: Error) => {
            // Swallow rather than kill the stream — one bad permission check
            // must not drop every other viewer's connection — but log it:
            // silently returning null here used to mean a legitimate event
            // just vanished with no trace.
            this.logger.warn(
              `canViewFacebookConversation failed for user ${user.id}, conversation ${event.conversationId}: ${error.message}`,
            );
            return null;
          }),
      ),
      filter((event): event is NonNullable<typeof event> => event !== null),
      map((event): MessageEvent => ({ data: event, type: 'conversation' })),
    );
    const heartbeat$ = interval(HEARTBEAT_MS).pipe(
      map((): MessageEvent => ({ data: { type: 'ping' }, type: 'ping' })),
    );
    return merge(changes$, heartbeat$);
  }

  /** Re-pulls conversations + messages from Facebook for the given (or every) Page. */
  @Post('sync')
  async sync(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SyncInboxDto,
  ) {
    const scope = await this.access.scope(user.id);
    const pages = dto.pageIds ?? scope.pageIds;
    for (const id of pages) this.access.assertSource(scope, 'FACEBOOK', id);
    if (!pages.length)
      return {
        pagesSynced: 0,
        conversationsSynced: 0,
        messagesSynced: 0,
        failures: [],
      };
    return this.syncService.syncPages(pages);
  }

  /**
   * Sends a Messenger reply as the Page and persists it locally.
   *
   * Accepts JSON for a plain text reply, or multipart/form-data with up to
   * `MAX_ATTACHMENTS_PER_MESSAGE` files under the `files` field (each
   * streamed on to Facebook as its own Send API call — see
   * `InboxSyncService.sendMessage`). A caption may ride along with them.
   * Returns an array: one entry per Facebook message actually sent.
   */
  @Post('messages')
  @UseInterceptors(
    FilesInterceptor('files', MAX_ATTACHMENTS_PER_MESSAGE, {
      limits: { fileSize: MAX_ATTACHMENT_BYTES },
    }),
  )
  async sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendInboxMessageDto,
    @UploadedFiles() files?: UploadedAttachment[],
  ) {
    const text = dto.message?.trim() ?? '';
    if (!text && !files?.length) {
      throw new BadRequestException(
        I18nContext.current()!.t('inbox.emptyMessageNoAttachment'),
      );
    }

    await this.access.assertFacebookReply(user.id, dto.pageId);
    const context = await this.performance?.prepare(user.id, dto.origin);
    const result = await this.syncService.sendMessage(
      user.id,
      dto.pageId,
      dto.recipientId,
      text,
      files?.map((file) => ({
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
      })),
    );
    const lastMessageId = result[result.length - 1]?.id;
    if (context && lastMessageId)
      await this.performance?.confirmed(
        context,
        'FACEBOOK',
        dto.pageId,
        lastMessageId,
      );
    return result;
  }

  /**
   * Streams back a file the Page sent out (see InboxAttachmentStorageService).
   * Public like a Facebook CDN link: the name is an unguessable random id,
   * not a session-scoped resource, so the browser can `<img src>` it
   * directly without a Bearer token.
   */
  @Public()
  @Get('attachments/:storedName')
  async getAttachment(
    @Param('storedName') storedName: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.set('Content-Type', await this.attachments.getContentType(storedName));
    return new StreamableFile(this.attachments.createReadStream(storedName));
  }

  /**
   * The next page of older messages, for "scrolled to the top, load more".
   * `before` is the `createdTime` of the oldest message currently shown.
   */
  @Get('conversations/:threadId/messages')
  getOlderMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Query() query: ListOlderMessagesDto,
  ) {
    return this.queryService.getOlderMessages(
      user.id,
      threadId,
      new Date(query.before),
      query.limit,
    );
  }

  /** Pins a thread to the top of the inbox, or unpins it. */
  @Patch('conversations/:threadId/pin')
  setPinned(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Body() dto: PinConversationDto,
  ) {
    return this.queryService.setPinned(user.id, threadId, dto.pinned);
  }

  @Patch('conversations/:threadId/read')
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
  ) {
    return this.queryService.markRead(user.id, threadId);
  }

  /**
   * Re-pulls this one conversation from Facebook (used when the agent opens
   * a thread nobody has replied to in 24h+, where our own copy is most
   * likely to have drifted) and writes it if it changed, then returns the
   * thread in the same shape `GET conversations` does.
   */
  @Post('conversations/:threadId/refresh')
  async refreshConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
  ) {
    await this.queryService.getConversation(user.id, threadId);
    const { updated } = await this.syncService.refreshConversation(threadId);
    return {
      updated,
      conversation: await this.queryService.getConversation(user.id, threadId),
    };
  }
}
