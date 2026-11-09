import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CreateTagDto, ListTagsDto, UpdateTagDto } from './dto/tag.dto';
import { TagsService } from './tags.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';

// Protected by the global JwtAuthGuard (see AuthModule).
@Controller('crm/tags')
export class TagsController {
  constructor(private readonly tagsService: TagsService) {}

  /** Tags for one Page (`?pageId=`), or every Page's when omitted. */
  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListTagsDto,
  ) {
    return this.tagsService.findAll(user.id, filters);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTagDto) {
    return this.tagsService.create(user.id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.tagsService.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tagsService.remove(user.id, id);
  }
}
