import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { ZaloGroupMembersService } from '../zalo-personal/zalo-group-members.service';
import {
  CreateZaloGroupDto,
  RenameZaloGroupDto,
  SearchZaloGroupCandidatesDto,
  ZaloGroupAvatarDto,
  ZaloGroupMembersDto,
} from './dto/manage-zalo-group.dto';
import {
  ZaloGroupManagementService,
  ZALO_GROUP_AVATAR_BYTES,
} from './zalo-group-management.service';
import { IncomingZaloFile } from './zalo-upload-validation';

/** JWT is enforced by the application guard; every service query is owner-scoped. */
@Controller('inbox/zalo/groups')
export class ZaloGroupManagementController {
  constructor(
    private readonly groups: ZaloGroupManagementService,
    private readonly members: ZaloGroupMembersService,
  ) {}

  @Get('member-candidates')
  candidates(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: SearchZaloGroupCandidatesDto,
  ) {
    return this.groups.candidates(user.id, dto);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateZaloGroupDto,
  ) {
    return this.groups.create(user.id, dto);
  }

  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  reconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateZaloGroupDto,
  ) {
    return this.groups.reconcile(user.id, dto);
  }

  @Get(':conversationId')
  info(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
  ) {
    return this.members.listMembers(user.id, id);
  }

  @Post(':conversationId/members')
  @HttpCode(HttpStatus.OK)
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloGroupMembersDto,
  ) {
    return this.groups.changeMembers(user.id, id, dto, 'ADD');
  }

  @Post(':conversationId/members/remove')
  @HttpCode(HttpStatus.OK)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloGroupMembersDto,
  ) {
    return this.groups.changeMembers(user.id, id, dto, 'REMOVE');
  }

  @Patch(':conversationId/name')
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: RenameZaloGroupDto,
  ) {
    return this.groups.rename(user.id, id, dto);
  }

  @Post(':conversationId/admins')
  @HttpCode(HttpStatus.OK)
  grantAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloGroupMembersDto,
  ) {
    return this.groups.changeMembers(user.id, id, dto, 'GRANT_ADMIN');
  }

  @Post(':conversationId/admins/remove')
  @HttpCode(HttpStatus.OK)
  revokeAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloGroupMembersDto,
  ) {
    return this.groups.changeMembers(user.id, id, dto, 'REVOKE_ADMIN');
  }

  @Post(':conversationId/avatar')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: ZALO_GROUP_AVATAR_BYTES,
        files: 1,
        fields: 2,
        // Busboy emits partsLimit at the threshold, including a valid last part.
        parts: 4,
      },
    }),
  )
  avatar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: ZaloGroupAvatarDto,
    @UploadedFile() file: IncomingZaloFile,
  ) {
    return this.groups.avatar(user.id, id, dto.requestId, file);
  }
}
