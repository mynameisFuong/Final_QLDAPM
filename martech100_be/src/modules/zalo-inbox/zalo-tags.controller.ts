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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import {
  CreateZaloTagDto,
  ListZaloTagsDto,
  UpdateZaloTagDto,
} from './dto/zalo-tag.dto';
import { ZaloTagsService } from './zalo-tags.service';

/** Protected by the global JwtAuthGuard; every route is scoped to the caller's own catalogue. */
@Controller('inbox/zalo/tags')
export class ZaloTagsController {
  constructor(private readonly tagsService: ZaloTagsService) {}

  /** The caller's whole tag catalogue — shared across every Zalo nick they own. */
  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListZaloTagsDto,
  ) {
    return this.tagsService.findAll(user.id, filters);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateZaloTagDto,
  ) {
    return this.tagsService.create(user.id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateZaloTagDto,
  ) {
    return this.tagsService.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tagsService.remove(user.id, id);
  }
}
