import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import {
  AddZaloPollOptionsDto,
  CreateZaloPollDto,
  SaveZaloReminderDto,
  VoteZaloPollDto,
  ZaloCollaborationPageDto,
  ZaloCollaborationLookupDto,
  ZaloCollaborationRequestDto,
} from './dto/zalo-collaboration.dto';
import { ZaloCollaborationService } from './zalo-collaboration.service';

/** Global JWT guard; service verifies source account owner and live group rights. */
@Controller('inbox/zalo')
export class ZaloCollaborationController {
  constructor(private readonly collaboration: ZaloCollaborationService) {}

  @Get('collaboration/capabilities')
  capabilities() {
    return this.collaboration.capabilities();
  }

  @Get('conversations/:conversationId/polls')
  polls(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Query() dto: ZaloCollaborationPageDto,
  ) {
    return this.collaboration.polls(user.id, id, dto);
  }

  @Get('conversations/:conversationId/polls/:pollId')
  poll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('pollId') pollId: string,
    @Query() dto: ZaloCollaborationLookupDto,
  ) {
    return this.collaboration.poll(user.id, id, pollId, dto.lookupPage);
  }

  @Post('conversations/:conversationId/polls')
  @HttpCode(200)
  createPoll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: CreateZaloPollDto,
  ) {
    return this.collaboration.createPoll(user.id, id, dto);
  }

  @Post('conversations/:conversationId/polls/:pollId/options')
  @HttpCode(200)
  options(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('pollId') pollId: string,
    @Body() dto: AddZaloPollOptionsDto,
  ) {
    return this.collaboration.changePoll(
      user.id,
      id,
      pollId,
      dto,
      'ADD_OPTIONS',
    );
  }

  @Post('conversations/:conversationId/polls/:pollId/votes')
  @HttpCode(200)
  vote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('pollId') pollId: string,
    @Body() dto: VoteZaloPollDto,
  ) {
    return this.collaboration.changePoll(user.id, id, pollId, dto, 'VOTE');
  }

  @Post('conversations/:conversationId/polls/:pollId/close')
  @HttpCode(200)
  close(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('pollId') pollId: string,
    @Body() dto: ZaloCollaborationRequestDto,
  ) {
    return this.collaboration.changePoll(user.id, id, pollId, dto, 'CLOSE');
  }

  @Get('conversations/:conversationId/reminders')
  reminders(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Query() dto: ZaloCollaborationPageDto,
  ) {
    return this.collaboration.reminders(user.id, id, dto);
  }

  @Post('conversations/:conversationId/reminders')
  @HttpCode(200)
  createReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: SaveZaloReminderDto,
  ) {
    return this.collaboration.saveReminder(user.id, id, dto);
  }

  @Patch('conversations/:conversationId/reminders/:reminderId')
  saveReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('reminderId') reminderId: string,
    @Body() dto: SaveZaloReminderDto,
  ) {
    return this.collaboration.saveReminder(user.id, id, dto, reminderId);
  }

  @Post('conversations/:conversationId/reminders/:reminderId/cancel')
  @HttpCode(200)
  cancelReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Param('reminderId') reminderId: string,
    @Body() dto: ZaloCollaborationRequestDto,
  ) {
    return this.collaboration.cancelReminder(
      user.id,
      id,
      reminderId,
      dto.requestId,
      dto.lookupPage,
    );
  }
}
