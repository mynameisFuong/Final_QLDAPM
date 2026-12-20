import { createHash } from 'crypto';
import {
  ZaloInboxStateService,
  ZALO_RECIPIENT_CANNOT_MESSAGE,
} from './zalo-inbox-state.service';
import { Optional } from '@nestjs/common';
import { EmployeePerformanceRecorder } from '../crm/employee-performance-recorder.service';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  MessageEvent,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Sse,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import {
  ZaloFilesUploadInterceptor,
  ZaloSingleFileUploadInterceptor,
  ZaloVoiceUploadInterceptor,
} from './zalo-files-upload.interceptor';
import { Observable, interval, map, merge } from 'rxjs';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';
import { AddZaloGroupMemberDto } from './dto/add-zalo-group-member.dto';
import { ZaloGroupMembersService } from '../zalo-personal/zalo-group-members.service';
import { ListOlderZaloMessagesDto } from './dto/list-older-zalo-messages.dto';
import {
  ListZaloSharedDto,
  SearchZaloMessagesDto,
  ZaloMessageContextDto,
} from './dto/list-zalo-shared.dto';
import { ListZaloConversationsDto } from './dto/list-zalo-conversations.dto';
import { OpenZaloDirectConversationDto } from './dto/open-zalo-direct-conversation.dto';
import { PinZaloConversationDto } from './dto/pin-zalo-conversation.dto';
import { ReactToZaloMessageDto } from './dto/react-to-zalo-message.dto';
import { SearchZaloContactDto } from './dto/search-zalo-contact.dto';
import { SendZaloFriendRequestDto } from './dto/send-zalo-friend-request.dto';
import { SendZaloMessageDto } from './dto/send-zalo-message.dto';
import { SendZaloStickerDto } from './dto/send-zalo-sticker.dto';
import { SyncZaloInboxDto } from './dto/sync-zalo-inbox.dto';
import { UpdateZaloConversationTagsDto } from './dto/update-zalo-conversation-tags.dto';
import {
  AliasZaloConversationDto,
  MuteZaloConversationDto,
  UnreadZaloConversationDto,
} from './dto/update-zalo-conversation-settings.dto';
import {
  ZaloStickerAccountQueryDto,
  ZaloStickerCatalogQueryDto,
  ZaloStickerSearchQueryDto,
  ZaloStickerSuggestQueryDto,
} from './dto/zalo-sticker-query.dto';
import { ZaloInboxConversationService } from './zalo-inbox-conversation.service';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import {
  CONVERSATIONS_PAGE_SIZE,
  ZaloInboxQueryService,
} from './zalo-inbox-query.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import { ZaloTagsService } from './zalo-tags.service';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloGroupManagementService } from './zalo-group-management.service';
import { ReplyZaloMessageDto } from './dto/reply-zalo-message.dto';
import { ZaloMessagePinsService } from './zalo-message-pins.service';
import { ListZaloPinsDto } from './dto/list-zalo-pins.dto';
import {
  ConfirmZaloRecallDto,
  ConfirmZaloForwardDto,
} from './dto/zalo-pc-action.dto';
import {
  SendZaloFilesDto,
  ValidateZaloFilesDto,
} from './dto/send-zalo-files.dto';
import { SendZaloVoiceDto } from './dto/send-zalo-voice.dto';
import { SearchZaloGlobalDto } from './dto/search-zalo-global.dto';
import { ZaloGlobalSearchService } from './zalo-global-search.service';
import {
  IncomingZaloUpload,
  validateZaloFiles,
  bufferZaloUpload,
} from './zalo-upload-validation';
import { I18nContext } from 'nestjs-i18n';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';

/** Keeps the SSE connection alive through proxies/load balancers that drop an idle stream. */
const HEARTBEAT_MS = 25_000;

/**
 * The Zalo inbox, protected by the global JwtAuthGuard. Every route is
 * scoped to the caller's own nicks — a personal Zalo account is not a shared
 * resource the way a Facebook Page is.
 */
@Controller('inbox/zalo')
export class ZaloInboxController {
  constructor(
    private readonly queryService: ZaloInboxQueryService,
    private readonly syncService: ZaloInboxSyncService,
    private readonly zaloPersonal: ZaloPersonalService,
    private readonly tagsService: ZaloTagsService,
    private readonly events: ZaloInboxEventsService,
    private readonly conversationService: ZaloInboxConversationService,
    private readonly groupMembers: ZaloGroupMembersService,
    private readonly actions: ZaloInboxActionsService,
    private readonly pins: ZaloMessagePinsService,
    private readonly globalSearch: ZaloGlobalSearchService,
    @Optional() private readonly state?: ZaloInboxStateService,
    @Optional() private readonly performance?: EmployeePerformanceRecorder,
    @Optional() private readonly groups?: ZaloGroupManagementService,
  ) {}

  /** The nicks available to filter and reply as. */
  @Get('accounts')
  listAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.zaloPersonal.listAccounts(user.id, { nonBlocking: true });
  }

  /**
   * Forces an immediate reconnect attempt for one nick (e.g. after it shows
   * "error"/"expired") instead of waiting for the background restore cron.
   * Fails with a clear message if the stored session is actually dead and
   * the nick needs a fresh QR scan.
   */
  @Post('accounts/:accountId/reconnect')
  @HttpCode(HttpStatus.OK)
  reconnectAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.reconnectAccount(user.id, accountId);
  }

  /**
   * Rebuilds each nick's inbox from Zalo: the websocket timeline (1-1 and
   * group history), per-group REST history, and a name/avatar refresh.
   */
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  sync(@CurrentUser() user: AuthenticatedUser, @Body() dto: SyncZaloInboxDto) {
    return this.syncService.syncAccounts(user.id, dto.accountId);
  }

  @McpScope('messages:read')
  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListZaloConversationsDto,
  ) {
    return this.queryService.listConversations(user.id, {
      ...(user.delegated ? { orgId: selectedMcpOrg(user) } : {}),
      accountId: query.accountId,
      q: query.q,
      onlyUnanswered: query.onlyUnanswered,
      unreadOnly: query.unreadOnly,
      tagIds: query.tagIds,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      // "Tất cả" (no unreadOnly) pages at CONVERSATIONS_PAGE_SIZE. A
      // unreadOnly request wants its whole (typically short) match set in
      // one shot, same as onlyUnanswered already did — no default cap
      // unless the caller asks for one explicitly.
      limit:
        query.limit ?? (query.unreadOnly ? undefined : CONVERSATIONS_PAGE_SIZE),
      offset: query.offset,
      includeMessages: false,
    });
  }

  @Get('capabilities')
  getCapabilities() {
    return this.conversationService.getCapabilities();
  }

  /** Searches only owner-scoped data already persisted by Zalo sync. */
  @Get('search')
  searchGlobal(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SearchZaloGlobalDto,
  ) {
    return this.globalSearch.search(user.id, query);
  }

  @Get('stickers/search')
  searchStickers(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ZaloStickerSearchQueryDto,
  ) {
    return this.conversationService.searchStickers(
      user.id,
      query.accountId,
      query.q,
      query.limit,
    );
  }

  /** Type-ahead for the composer; declared before `stickers/categories/:cateId`. */
  @Get('stickers/suggestions')
  suggestStickers(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ZaloStickerSuggestQueryDto,
  ) {
    return this.conversationService.suggestStickers(
      user.id,
      query.accountId,
      query.q,
      query.limit,
    );
  }

  @Get('stickers/categories')
  getStickerCategories(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ZaloStickerAccountQueryDto,
  ) {
    return this.conversationService.getStickerCategories(
      user.id,
      query.accountId,
    );
  }

  @Get('stickers/categories/:cateId')
  getStickerCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('cateId', ParseIntPipe) cateId: number,
    @Query() query: ZaloStickerAccountQueryDto,
  ) {
    return this.conversationService.getStickerCategory(
      user.id,
      query.accountId,
      cateId,
    );
  }

  @Get('stickers')
  getStickerCatalog(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ZaloStickerCatalogQueryDto,
  ) {
    return this.conversationService.getStickerCatalog(
      user.id,
      query.accountId,
      query.q,
      query.limit,
    );
  }

  /**
   * Authenticated realtime feed for this user's personal Zalo accounts.
   * The existing conversations endpoint remains the polling fallback.
   */
  @Sse('stream')
  stream(@CurrentUser() user: AuthenticatedUser): Observable<MessageEvent> {
    const changes$ = this.events.streamFor(user.id).pipe(
      map((event): MessageEvent => ({
        type: event.type,
        data: event.data,
      })),
    );
    const heartbeat$ = interval(HEARTBEAT_MS).pipe(
      map((): MessageEvent => ({ type: 'ping', data: { type: 'ping' } })),
    );
    return merge(changes$, heartbeat$);
  }

  @McpScope('messages:read')
  @Get('conversations/:conversationId')
  getConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.queryService.getConversation(
      user.id,
      conversationId,
      selectedMcpOrg(user),
    );
  }

  @Get('conversations/:conversationId/profile')
  getConversationProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.conversationService.getProfile(user.id, conversationId);
  }

  @Get([
    'conversations/:conversationId/members',
    'conversations/:conversationId/group-info',
  ])
  getGroupMembers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.groupMembers.listMembers(user.id, conversationId);
  }

  @Get('conversations/:conversationId/settings')
  getConversationSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.conversationService.getSettings(user.id, conversationId);
  }

  @Get('conversations/:conversationId/shared')
  getShared(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: ListZaloSharedDto,
  ) {
    return this.conversationService.getShared(user.id, conversationId, query);
  }

  @Post('conversations/:conversationId/backfill')
  @HttpCode(HttpStatus.OK)
  backfillConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.syncService.backfillConversation(user.id, conversationId);
  }

  @Post('conversations/:conversationId/stickers')
  sendSticker(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: SendZaloStickerDto,
  ) {
    return dto.requestId
      ? this.actions.sendSticker(user.id, conversationId, dto.requestId, dto)
      : this.conversationService.sendSticker(user.id, conversationId, dto);
  }

  /** Sends one voice note (multipart `file`, AAC or M4A). */
  @Post('conversations/:conversationId/voice')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(ZaloVoiceUploadInterceptor)
  async sendVoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: SendZaloVoiceDto,
    @UploadedFile() upload?: IncomingZaloUpload,
  ) {
    const file = await bufferZaloUpload(upload);
    return this.actions.sendVoice(
      user.id,
      conversationId,
      dto.requestId,
      file,
      dto.durationMs,
    );
  }

  @Get('messages/:messageId/voice')
  getVoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return this.queryService.getVoice(user.id, messageId);
  }

  @Get('conversations/:conversationId/messages')
  getOlderMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: ListOlderZaloMessagesDto,
  ) {
    return this.queryService.getOlderMessages(
      user.id,
      conversationId,
      new Date(query.before),
      query.limit,
      query.beforeId,
    );
  }

  @Get('conversations/:conversationId/search')
  searchMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: SearchZaloMessagesDto,
  ) {
    return this.conversationService.searchMessages(
      user.id,
      conversationId,
      query,
    );
  }

  @Get('conversations/:conversationId/messages/:messageId/context')
  getMessageContext(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Query() query: ZaloMessageContextDto,
  ) {
    return this.queryService.getMessageContext(
      user.id,
      conversationId,
      messageId,
      query.limit,
    );
  }

  /**
   * Sends a reply. Accepts JSON for plain text, or multipart/form-data with a
   * `file` field. Multipart data is spooled privately and removed after the
   * request; only one bounded buffer is handed to zca-js for this legacy send.
   */
  @Post('messages')
  @UseInterceptors(ZaloSingleFileUploadInterceptor)
  async sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendZaloMessageDto,
    @UploadedFile() upload?: IncomingZaloUpload,
  ) {
    const file = await bufferZaloUpload(upload);
    if (file) {
      const [validated] = validateZaloFiles([file]);
      file.originalname = validated.attachment.filename;
      file.mimetype = validated.attachment.contentType;
    }
    const text = dto.message?.trim() ?? '';
    if (!text && !file) {
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.emptyMessageNoAttachment'),
      );
    }

    if (dto.requestId && this.state) {
      if (
        text &&
        !file &&
        !dto.mentions?.length &&
        process.env.ZALO_INBOX_LOCAL_DEMO_REPLIES === 'true'
      ) {
        const simulated = await this.state.simulateDemoSend(
          user.id,
          dto.accountId,
          dto.threadId,
          dto.requestId,
          text,
        );
        if (simulated) return simulated;
      }
      const context = await this.performance?.prepare(user.id, dto.origin);
      const response = await this.state.send(
        user.id,
        dto.accountId,
        dto.threadId,
        dto.requestId,
        {
          text,
          ...(dto.origin ? { origin: dto.origin } : {}),
          ...(dto.mentions?.length ? { mentions: dto.mentions } : {}),
          file: file
            ? {
                name: file.originalname,
                type: file.mimetype,
                hash: createHash('sha256').update(file.buffer).digest('hex'),
              }
            : null,
        },
        () =>
          this.syncService.sendMessage(
            user.id,
            dto.accountId,
            dto.threadId,
            text,
            file && {
              buffer: file.buffer,
              filename: file.originalname,
              contentType: file.mimetype,
            },
            undefined,
            dto.mentions,
          ),
      );
      if (
        response.status === 'FAILED' ||
        response.errorCode?.startsWith('ZALO_UPSTREAM_HTTP_')
      ) {
        throw new HttpException(
          {
            ...response,
            error: response.errorCode ?? 'ZALO_SEND_FAILED',
            details: { ...response },
            message:
              response.errorCode === ZALO_RECIPIENT_CANNOT_MESSAGE
                ? 'Người này đang chặn tin nhắn từ người chưa kết bạn. Hãy gửi lời mời kết bạn trước khi nhắn.'
                : 'Không thể xác nhận gửi tin Zalo thành công.',
          },
          response.errorCode === 'ZALO_RATE_LIMITED'
            ? HttpStatus.TOO_MANY_REQUESTS
            : response.errorCode === 'ZALO_ACCOUNT_OFFLINE'
              ? HttpStatus.SERVICE_UNAVAILABLE
              : HttpStatus.BAD_GATEWAY,
        );
      }
      if (context)
        await this.performance?.confirmed(
          context,
          'ZALO',
          dto.accountId,
          response.messageId,
        );
      return response;
    }
    const context = await this.performance?.prepare(user.id, dto.origin);
    const result = await this.syncService.sendMessage(
      user.id,
      dto.accountId,
      dto.threadId,
      text,
      file && {
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
      },
      undefined,
      dto.mentions,
    );
    if (context)
      await this.performance?.confirmed(
        context,
        'ZALO',
        dto.accountId,
        result.messageId,
      );
    return { sent: Boolean(result.messageId), messageId: result.messageId };
  }

  @Post('files')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(ZaloFilesUploadInterceptor)
  sendFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendZaloFilesDto,
    @UploadedFiles() files: IncomingZaloUpload[],
  ) {
    return this.actions.sendFiles(
      user.id,
      dto.conversationId,
      dto.requestId,
      files,
    );
  }

  @Post('files/validate')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(ZaloFilesUploadInterceptor)
  validateFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ValidateZaloFilesDto,
    @UploadedFiles() files: IncomingZaloUpload[],
  ) {
    return this.actions.validateFiles(user.id, dto.conversationId, files);
  }

  /** Recalls ("thu hồi") a message this user sent. */
  @Post('messages/:messageId/undo')
  @HttpCode(HttpStatus.OK)
  undoMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return this.syncService.undoMessage(user.id, messageId);
  }

  /** Reacts to a message, or removes the caller's reaction when `icon` is empty. */
  @Post('messages/:messageId/reaction')
  @HttpCode(HttpStatus.OK)
  reactToMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: ReactToZaloMessageDto,
  ) {
    return dto.requestId
      ? this.actions.react(user.id, messageId, dto.requestId, dto.icon ?? '')
      : this.syncService.reactToMessage(user.id, messageId, dto.icon ?? '');
  }

  @Post('messages/:messageId/reply')
  @HttpCode(HttpStatus.OK)
  replyToMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: ReplyZaloMessageDto,
  ) {
    return this.actions.reply(user.id, messageId, dto.requestId, dto.message);
  }

  @Get('actions/:requestId')
  getActionStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ) {
    return this.groups
      ? this.groups.actionStatus(user.id, requestId)
      : this.actions.status(user.id, requestId);
  }

  @Post('messages/:messageId/pin')
  @HttpCode(HttpStatus.OK)
  pinMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return this.pins.pin(user.id, messageId);
  }

  @Delete('messages/:messageId/pin')
  unpinMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return this.pins.unpin(user.id, messageId);
  }

  @Get('conversations/:conversationId/pins')
  listMessagePins(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: ListZaloPinsDto,
  ) {
    return this.pins.list(user.id, conversationId, query.limit, query.cursor);
  }

  @Post('messages/:messageId/recall')
  @HttpCode(HttpStatus.OK)
  recallMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: ConfirmZaloRecallDto,
  ) {
    return this.actions.recall(user.id, messageId, dto.requestId, dto.mode);
  }

  @Post('messages/:messageId/forward')
  @HttpCode(HttpStatus.OK)
  forwardMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: ConfirmZaloForwardDto,
  ) {
    return this.actions.forward(
      user.id,
      messageId,
      dto.destinationConversationId,
      dto.requestId,
    );
  }

  /** Looks up a Zalo user by phone number, with this nick's friend status. */
  @Get('contacts/search')
  searchContact(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SearchZaloContactDto,
  ) {
    return this.syncService.searchContactByPhone(
      user.id,
      query.accountId,
      query.phoneNumber,
    );
  }

  /** Sends a friend request ("kết bạn") to a user found via the search above. */
  @Post('contacts/:userId/friend-requests')
  @HttpCode(HttpStatus.OK)
  sendFriendRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') targetUserId: string,
    @Body() dto: SendZaloFriendRequestDto,
  ) {
    return this.syncService.sendFriendRequest(
      user.id,
      dto.accountId,
      targetUserId,
      dto.message,
    );
  }

  /**
   * Opens the 1-1 thread with a Zalo user so the nick can send the first
   * message. Deliberately independent of friendship: Zalo allows messaging
   * someone who hasn't accepted a friend request, and has no call that
   * creates an empty chat, so the thread is materialised here and returned
   * ready for the composer.
   */
  @Post('conversations/direct')
  @HttpCode(HttpStatus.OK)
  async openDirectConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OpenZaloDirectConversationDto,
  ) {
    const { conversationId } = await this.syncService.openDirectConversation(
      user.id,
      dto.accountId,
      dto.userId,
      dto.displayName,
    );
    return this.queryService.getConversation(user.id, conversationId);
  }

  /** Adds someone to a group thread by phone number. */
  @Post('conversations/:conversationId/members')
  @HttpCode(HttpStatus.OK)
  addGroupMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: AddZaloGroupMemberDto,
  ) {
    return this.syncService.addGroupMember(
      user.id,
      conversationId,
      dto.phoneNumber,
    );
  }

  @Patch('conversations/:conversationId/pin')
  setPinned(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: PinZaloConversationDto,
  ) {
    return this.conversationService.setPinned(
      user.id,
      conversationId,
      dto.pinned,
    );
  }

  @Patch('conversations/:conversationId/read')
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.queryService.markRead(user.id, conversationId);
  }

  @Patch('conversations/:conversationId/unread')
  setUnread(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: UnreadZaloConversationDto,
  ) {
    return this.queryService.setUnread(user.id, conversationId, dto.unread);
  }

  @Patch('conversations/:conversationId/mute')
  setMuted(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: MuteZaloConversationDto,
  ) {
    return this.conversationService.setMuted(
      user.id,
      conversationId,
      dto.muted,
      dto.durationSeconds,
    );
  }

  @Patch('conversations/:conversationId/alias')
  setAlias(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: AliasZaloConversationDto,
  ) {
    return this.conversationService.setAlias(
      user.id,
      conversationId,
      dto.alias ?? null,
    );
  }

  @Delete('conversations/:conversationId/members/self')
  @HttpCode(HttpStatus.OK)
  leaveGroup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.conversationService.leaveGroup(user.id, conversationId);
  }

  @Delete('conversations/:conversationId')
  @HttpCode(HttpStatus.OK)
  deleteConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.conversationService.deleteConversation(user.id, conversationId);
  }

  @Patch('conversations/:conversationId/tags')
  setConversationTags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: UpdateZaloConversationTagsDto,
  ) {
    return this.tagsService.setConversationTags(user.id, conversationId, dto);
  }
}
