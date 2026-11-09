import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ListUnifiedConversationsDto } from './dto/list-unified-conversations.dto';
import { UnifiedInboxService } from './unified-inbox.service';

/** Protected by the global JwtAuthGuard, same as every other controller. */
@Controller('inbox/unified')
export class UnifiedInboxController {
  constructor(private readonly unifiedInbox: UnifiedInboxService) {}

  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListUnifiedConversationsDto,
  ) {
    return this.unifiedInbox.listConversations(user.id, {
      onlyUnanswered: query.onlyUnanswered,
      source: query.source,
    });
  }
}
