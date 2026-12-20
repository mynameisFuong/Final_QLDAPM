import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ListOlderZaloMessagesDto } from '../zalo-inbox/dto/list-older-zalo-messages.dto';
import { ListZaloConversationsDto } from '../zalo-inbox/dto/list-zalo-conversations.dto';
import { UnreadZaloConversationDto } from '../zalo-inbox/dto/update-zalo-conversation-settings.dto';
import { PinZaloConversationDto } from '../zalo-inbox/dto/pin-zalo-conversation.dto';
import { ReactToZaloMessageDto } from '../zalo-inbox/dto/react-to-zalo-message.dto';
import { SendZaloMessageDto } from '../zalo-inbox/dto/send-zalo-message.dto';
import { UpdateZaloConversationTagsDto } from '../zalo-inbox/dto/update-zalo-conversation-tags.dto';
import {
  CreateZaloTagDto,
  ListZaloTagsDto,
  UpdateZaloTagDto,
} from '../zalo-inbox/dto/zalo-tag.dto';
import {
  ZaloBulkDashboardQueryDto,
  ZaloDashboardDailyQueryDto,
  ZaloDashboardQueryDto,
} from '../zalo-inbox/dto/zalo-dashboard-query.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { RequestJoinDto } from './dto/request-join.dto';
import { RespondInviteDto } from './dto/respond-invite.dto';
import { ReviewJoinRequestDto } from './dto/review-join-request.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { OrganizationsService } from './organizations.service';
import { I18nContext } from 'nestjs-i18n';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';

/**
 * The whole upload is buffered in memory before being handed to zca-js, so
 * this cap is about our own footprint rather than a Zalo limit — matches
 * `ZaloInboxController`'s own cap for the same reason.
 */
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/**
 * The fields multer puts on an in-memory upload. Declared here rather than
 * pulling in @types/multer for three properties.
 */
interface UploadedAttachment {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

/**
 * Protected by the global JwtAuthGuard. Org-admin-ness is per-row (an
 * `OrganizationMember.role`), not a JWT claim, so it's checked inside
 * `OrganizationsService` rather than with a `@Roles()` guard here.
 */
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrganizationDto,
  ) {
    return this.organizations.createOrganization(user.id, dto.name);
  }

  /** Every organization the caller belongs to — a user may belong to several. */
  @McpScope('account:read')
  @Get('me')
  async listMine(@CurrentUser() user: AuthenticatedUser) {
    const orgId = selectedMcpOrg(user);
    const memberships = await this.organizations.listMine(user.id);
    return orgId === undefined
      ? memberships
      : memberships.filter((row) => row.organization.id === orgId);
  }

  @Post('join-requests')
  requestToJoin(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestJoinDto,
  ) {
    return this.organizations.requestToJoin(user.id, dto.orgId);
  }

  /** Invites a user by username — they get a notification and must accept before joining. */
  @Post(':id/members')
  addMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.organizations.inviteMember(orgId, user.id, dto.username);
  }

  /** Pending invites addressed to the current user, across any org. */
  @Get('invites/me')
  listMyInvites(@CurrentUser() user: AuthenticatedUser) {
    return this.organizations.listMyInvites(user.id);
  }

  @Post('invites/:inviteId/respond')
  respondToInvite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('inviteId') inviteId: string,
    @Body() dto: RespondInviteDto,
  ) {
    return this.organizations.respondToInvite(user.id, inviteId, dto.accept);
  }

  @Patch(':id/members/:userId')
  updateMemberRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.organizations.updateMemberRole(
      orgId,
      user.id,
      targetUserId,
      dto.role,
    );
  }

  @Delete(':id/members/:userId')
  removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
  ) {
    return this.organizations.removeMember(orgId, user.id, targetUserId);
  }

  @Get(':id/members/:userId/connections')
  getMemberConnections(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
  ) {
    return this.organizations.getMemberConnections(
      orgId,
      user.id,
      targetUserId,
    );
  }

  /** Org admin reads a member's Zalo conversation list — never their Facebook/Zalo credentials. */
  @Get(':id/members/:userId/zalo/conversations')
  listMemberZaloConversations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Query() query: ListZaloConversationsDto,
  ) {
    return this.organizations.listMemberZaloConversations(
      orgId,
      user.id,
      targetUserId,
      { accountId: query.accountId, onlyUnanswered: query.onlyUnanswered },
    );
  }

  @Get(':id/members/:userId/zalo/conversations/:conversationId')
  getMemberZaloConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.organizations.getMemberZaloConversation(
      orgId,
      user.id,
      targetUserId,
      conversationId,
    );
  }

  @Get(':id/members/:userId/zalo/conversations/:conversationId/messages')
  getMemberZaloOlderMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: ListOlderZaloMessagesDto,
  ) {
    return this.organizations.getMemberZaloOlderMessages(
      orgId,
      user.id,
      targetUserId,
      conversationId,
      new Date(query.before),
      query.limit,
    );
  }

  /** Org admin sends a Zalo reply as one of a member's nicks. */
  @Post(':id/members/:userId/zalo/messages')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES } }),
  )
  async sendMemberZaloMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Body() dto: SendZaloMessageDto,
    @UploadedFile() file?: UploadedAttachment,
  ) {
    const text = dto.message?.trim() ?? '';
    if (!text && !file) {
      throw new BadRequestException(
        I18nContext.current()!.t('inbox.emptyMessageNoAttachment'),
      );
    }

    const result = await this.organizations.sendMemberZaloMessage(
      orgId,
      user.id,
      targetUserId,
      dto.accountId,
      dto.threadId,
      text,
      file && {
        buffer: file.buffer,
        filename: file.originalname,
        contentType: file.mimetype,
      },
    );
    return { sent: true, messageId: result.messageId };
  }

  /** Org admin reads the tag catalogue for one of a member's nicks. */
  @Get(':id/members/:userId/zalo/tags')
  listMemberZaloTags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Query() filters: ListZaloTagsDto,
  ) {
    return this.organizations.listMemberZaloTags(
      orgId,
      user.id,
      targetUserId,
      filters,
    );
  }

  /** Org admin sets the tag set on one of a member's conversations. */
  @Patch(':id/members/:userId/zalo/conversations/:conversationId/tags')
  setMemberConversationTags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: UpdateZaloConversationTagsDto,
  ) {
    return this.organizations.setMemberConversationTags(
      orgId,
      user.id,
      targetUserId,
      conversationId,
      dto,
    );
  }

  /** Org admin creates a tag on one of a member's nicks. */
  @Post(':id/members/:userId/zalo/tags')
  createMemberZaloTag(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Body() dto: CreateZaloTagDto,
  ) {
    return this.organizations.createMemberZaloTag(
      orgId,
      user.id,
      targetUserId,
      dto,
    );
  }

  /** Org admin edits a tag belonging to one of a member's nicks. */
  @Patch(':id/members/:userId/zalo/tags/:tagId')
  updateMemberZaloTag(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('tagId') tagId: string,
    @Body() dto: UpdateZaloTagDto,
  ) {
    return this.organizations.updateMemberZaloTag(
      orgId,
      user.id,
      targetUserId,
      tagId,
      dto,
    );
  }

  /** Org admin deletes a tag belonging to one of a member's nicks. */
  @Delete(':id/members/:userId/zalo/tags/:tagId')
  deleteMemberZaloTag(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('tagId') tagId: string,
  ) {
    return this.organizations.deleteMemberZaloTag(
      orgId,
      user.id,
      targetUserId,
      tagId,
    );
  }

  @Patch(':id/members/:userId/zalo/conversations/:conversationId/unread')
  setMemberConversationUnread(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: UnreadZaloConversationDto,
  ) {
    return this.organizations.setMemberConversationUnread(
      orgId,
      user.id,
      targetUserId,
      conversationId,
      dto.unread,
    );
  }

  /** Org admin pins/unpins one of a member's conversations. */
  @Patch(':id/members/:userId/zalo/conversations/:conversationId/pin')
  setMemberConversationPinned(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: PinZaloConversationDto,
  ) {
    return this.organizations.setMemberConversationPinned(
      orgId,
      user.id,
      targetUserId,
      conversationId,
      dto.pinned,
    );
  }

  /** Org admin recalls a message sent from one of a member's nicks. */
  @Post(':id/members/:userId/zalo/messages/:messageId/undo')
  undoMemberZaloMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('messageId') messageId: string,
  ) {
    return this.organizations.undoMemberZaloMessage(
      orgId,
      user.id,
      targetUserId,
      messageId,
    );
  }

  /** Org admin reacts to a message in one of a member's conversations. */
  @Post(':id/members/:userId/zalo/messages/:messageId/reaction')
  reactToMemberZaloMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('userId') targetUserId: string,
    @Param('messageId') messageId: string,
    @Body() dto: ReactToZaloMessageDto,
  ) {
    return this.organizations.reactToMemberZaloMessage(
      orgId,
      user.id,
      targetUserId,
      messageId,
      dto.icon ?? '',
    );
  }

  /** Org-wide Zalo dashboard — every member's nicks, rolled up. Admin-only. */
  @Get(':id/zalo/dashboard')
  getZaloDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Query() query: ZaloDashboardQueryDto,
  ) {
    return this.organizations.getZaloDashboard(orgId, user.id, {
      tagId: query.tagId,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    });
  }

  /** Daily message-count timeline for the dashboard's line chart. Admin-only. */
  @Get(':id/zalo/dashboard/daily')
  getZaloDashboardDaily(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Query() query: ZaloDashboardDailyQueryDto,
  ) {
    return this.organizations.getZaloDashboardDaily(orgId, user.id, {
      tagId: query.tagId,
      accountIds: query.accountIds,
      ownerUserIds: query.ownerUserIds,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    });
  }

  /** Bulk-sending stats (campaigns, customers, messages) for the dashboard's "Gửi hàng loạt" section. */
  @Get(':id/zalo/dashboard/bulk')
  getZaloBulkDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Query() query: ZaloBulkDashboardQueryDto,
  ) {
    return this.organizations.getZaloBulkDashboard(orgId, user.id, {
      accountIds: query.accountIds,
      ownerUserIds: query.ownerUserIds,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
    });
  }

  @Get(':id/join-requests')
  listJoinRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
  ) {
    return this.organizations.listJoinRequests(orgId, user.id);
  }

  @Patch(':id/join-requests/:requestId')
  reviewJoinRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orgId: string,
    @Param('requestId') requestId: string,
    @Body() dto: ReviewJoinRequestDto,
  ) {
    return this.organizations.reviewJoinRequest(
      orgId,
      user.id,
      requestId,
      dto.approve,
    );
  }
}
