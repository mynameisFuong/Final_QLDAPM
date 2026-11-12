import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ZaloInboxStateService } from './zalo-inbox-state.service';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloConversationPreferencesDto } from './dto/zalo-conversation-preferences.dto';

@Controller('inbox/zalo')
export class ZaloInboxStateController {
  constructor(
    private readonly state: ZaloInboxStateService,
    private readonly actions: ZaloInboxActionsService,
  ) {}
  @Get('conversations/:conversationId/preferences')
  preferences(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ) {
    return this.state.preferences(user.id, id);
  }
  @Patch('conversations/:conversationId/preferences')
  async patch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloConversationPreferencesDto,
  ) {
    if (!dto.syncToZalo) return this.state.patch(user.id, id, dto);
    await this.state.preferences(user.id, id);
    return this.actions.execute(
      user.id,
      dto.requestId!,
      ['conversation-native-settings', id, dto],
      () => {},
      async () => this.state.patch(user.id, id, dto),
    );
  }
  @Get('messages/:messageId/status')
  message(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) id: string,
  ) {
    return this.state.messageState(user.id, id);
  }
  @Get('send-attempts/:requestId')
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('requestId', ParseUUIDPipe) id: string,
  ) {
    return this.state.sendStatus(user.id, id);
  }
}
