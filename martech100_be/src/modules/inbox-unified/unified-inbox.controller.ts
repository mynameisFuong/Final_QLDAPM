import {
  Controller,
  Get,
  Logger,
  MessageEvent,
  Optional,
  Query,
  Sse,
} from '@nestjs/common';
import {
  Observable,
  concatMap,
  filter,
  interval,
  map,
  merge,
} from 'rxjs';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { CrmAccessService } from '../crm/crm-access.service';
import { InboxEventsService } from '../inbox/inbox-events.service';
import { ZaloInboxEventsService } from '../zalo-inbox/zalo-inbox-events.service';
import { ListUnifiedConversationsDto } from './dto/list-unified-conversations.dto';
import { UnifiedInboxService } from './unified-inbox.service';

/** Keeps the SSE connection alive through proxies/load balancers that drop an idle stream. */
const HEARTBEAT_MS = 25_000;

/** Protected by the global JwtAuthGuard, same as every other controller. */
@Controller('inbox/unified')
export class UnifiedInboxController {
  private readonly logger = new Logger(UnifiedInboxController.name);

  constructor(
    private readonly unifiedInbox: UnifiedInboxService,
    @Optional() private readonly fbEvents?: InboxEventsService,
    @Optional() private readonly zaloEvents?: ZaloInboxEventsService,
    @Optional() private readonly access?: CrmAccessService,
  ) {}

  @McpScope('messages:read')
  @Get('summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListUnifiedConversationsDto,
  ) {
    return this.unifiedInbox.getHubSummary(
      user.id,
      query.source,
      selectedMcpOrg(user),
    );
  }

  @McpScope('messages:read')
  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListUnifiedConversationsDto,
  ) {
    return this.unifiedInbox.listConversations(user.id, {
      ...(user.delegated ? { orgId: selectedMcpOrg(user) } : {}),
      onlyUnanswered: query.onlyUnanswered,
      unreadOnly: query.unreadOnly,
      source: query.source,
      accountId: query.accountId,
      q: query.q,
      tagIds: query.tagIds,
      limit: query.limit,
      offset: query.offset,
      includeMessages: query.includeMessages,
    });
  }

  /**
   * Unified Server-Sent Events stream merging Facebook and Zalo inbox events
   * into a single connection so the `/omnichannel` UI only holds one SSE stream.
   */
  @Sse('stream')
  stream(@CurrentUser() user: AuthenticatedUser): Observable<MessageEvent> {
    const streams: Observable<MessageEvent>[] = [];

    if (this.fbEvents && this.access) {
      const access = this.access;
      streams.push(
        this.fbEvents.stream.pipe(
          concatMap((event) =>
            access
              .canViewFacebookConversation(user.id, event.conversationId)
              .then((allowed) => (allowed ? event : null))
              .catch((error: Error) => {
                this.logger.warn(
                  `canViewFacebookConversation failed for user ${user.id}, conversation ${event.conversationId}: ${error.message}`,
                );
                return null;
              }),
          ),
          filter(
            (event): event is NonNullable<typeof event> => event !== null,
          ),
          map(
            (event): MessageEvent => ({
              type: 'conversation',
              data: {
                source: 'FACEBOOK',
                conversationId: event.conversationId,
              },
            }),
          ),
        ),
      );
    }

    if (this.zaloEvents) {
      streams.push(
        this.zaloEvents.streamFor(user.id).pipe(
          map(
            (event): MessageEvent => ({
              type: 'conversation',
              data: {
                source: 'ZALO',
                eventType: event.type,
                conversationId:
                  typeof event.data?.conversationId === 'string'
                    ? event.data.conversationId
                    : null,
                data: event.data,
              },
            }),
          ),
        ),
      );
    }

    const heartbeat$ = interval(HEARTBEAT_MS).pipe(
      map((): MessageEvent => ({ type: 'ping', data: { type: 'ping' } })),
    );
    streams.push(heartbeat$);

    return merge(...streams);
  }
}
