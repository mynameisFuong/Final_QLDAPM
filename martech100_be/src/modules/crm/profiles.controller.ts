import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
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

@Controller('crm/profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}
  @Get() list(@CurrentUser() u: AuthenticatedUser, @Query() q: ProfileListDto) {
    return this.profiles.list(u.id, q);
  }
  @Post() create(
    @CurrentUser() u: AuthenticatedUser,
    @Body() b: CreateProfileDto,
  ) {
    return this.profiles.create(u.id, b);
  }
  @Get('stats') stats(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.stats(u.id);
  }
  @Get('assignees') assignees(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.assignees(u.id);
  }
  @Get('tags') tags(@CurrentUser() u: AuthenticatedUser) {
    return this.profiles.listTags(u.id);
  }
  @Post('tags') createTag(
    @CurrentUser() u: AuthenticatedUser,
    @Body() b: CrmTagDto,
  ) {
    return this.profiles.createTag(u.id, b);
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
  @Get(':id') detail(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.profiles.detail(u.id, id);
  }
  @Patch(':id') update(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: UpdateProfileDto,
  ) {
    return this.profiles.update(u.id, id, b);
  }
  @Patch(':id/assignment') assign(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: AssignProfileDto,
  ) {
    return this.profiles.assign(u.id, id, b);
  }
  @Patch(':id/tags') setTags(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ProfileTagsDto,
  ) {
    return this.profiles.tags(u.id, id, b);
  }
  @Post(':id/notes') note(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ProfileNoteDto,
  ) {
    return this.profiles.note(u.id, id, b);
  }
  @Get(':id/activities') activity(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ProfileListDto,
  ) {
    return this.profiles.activity(u.id, id, q);
  }
  @Get(':id/interactions') interactions(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: InteractionQueryDto,
  ) {
    return this.profiles.interactions(u.id, id, q);
  }
  @Get(':id/notes') notes(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ProfileListDto,
  ) {
    return this.profiles.notes(u.id, id, q);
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
