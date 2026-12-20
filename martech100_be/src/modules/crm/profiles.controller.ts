import { DelegatedCrmOutputInterceptor } from './delegated-crm-output.interceptor';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { ProfilesService } from './profiles.service';
import {
  AssignProfileDto,
  CreateProfileDto,
  CrmTagDto,
  InteractionQueryDto,
  LinkIdentityDto,
  ProfileIdentityDto,
  ProfileListDto,
  ProfileNoteDto,
  ProfileTagsDto,
  SplitIdentityDto,
  SyncProfilesDto,
  UpdateProfileDto,
} from './dto/profile.dto';

@UseInterceptors(DelegatedCrmOutputInterceptor)
@Controller('crm/profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}
  @McpScope('contacts:read')
  @Get()
  list(@CurrentUser() u: AuthenticatedUser, @Query() q: ProfileListDto) {
    return this.profiles.list(u.id, q, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Post()
  create(@CurrentUser() u: AuthenticatedUser, @Body() b: CreateProfileDto) {
    return this.profiles.create(u.id, b, selectedMcpOrg(u));
  }
  @McpScope('contacts:read')
  @Get('stats')
  stats(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.stats(u.id, selectedMcpOrg(u));
  }
  @McpScope('contacts:read')
  @Get('assignees')
  assignees(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.assignees(u.id, selectedMcpOrg(u));
  }
  @McpScope('contacts:read')
  @Get('tags')
  tags(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.listTags(u.id, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Post('tags')
  createTag(@CurrentUser() u: AuthenticatedUser, @Body() b: CrmTagDto) {
    return this.profiles.createTag(u.id, b, selectedMcpOrg(u));
  }
  @Post('sync') sync(
    @CurrentUser() u: AuthenticatedUser,
    @Body() b: SyncProfilesDto,
  ) {
    return this.profiles.sync(u.id, b);
  }
  @Post('from-source') fromSource(
    @CurrentUser() u: AuthenticatedUser,
    @Body() b: ProfileIdentityDto,
  ) {
    return this.profiles.fromSource(u.id, b);
  }
  @McpScope('contacts:read')
  @Get(':id')
  detail(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.profiles.detail(u.id, id, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Patch(':id')
  update(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: UpdateProfileDto,
  ) {
    return this.profiles.update(u.id, id, b, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Patch(':id/assignment')
  assign(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: AssignProfileDto,
  ) {
    return this.profiles.assign(u.id, id, b, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Patch(':id/tags')
  setTags(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ProfileTagsDto,
  ) {
    return this.profiles.tags(u.id, id, b, selectedMcpOrg(u));
  }
  @McpScope('contacts:write')
  @Post(':id/notes')
  note(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ProfileNoteDto,
  ) {
    return this.profiles.note(u.id, id, b, selectedMcpOrg(u));
  }
  @McpScope('contacts:read')
  @Get(':id/activities')
  activity(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ProfileListDto,
  ) {
    return this.profiles.activity(u.id, id, q, selectedMcpOrg(u));
  }
  @Get(':id/interactions') interactions(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: InteractionQueryDto,
  ) {
    return this.profiles.interactions(u.id, id, q);
  }
  @McpScope('contacts:read')
  @Get(':id/notes')
  notes(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ProfileListDto,
  ) {
    return this.profiles.notes(u.id, id, q, selectedMcpOrg(u));
  }
  @Get(':id/source-notes') sourceNotes(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ProfileListDto,
  ) {
    return this.profiles.sourceNotes(u.id, id, q);
  }
  @Post(':id/link') link(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: LinkIdentityDto,
  ) {
    return this.profiles.link(u.id, id, b);
  }
  @Post(':id/split') split(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: SplitIdentityDto,
  ) {
    return this.profiles.split(u.id, id, b);
  }
}
