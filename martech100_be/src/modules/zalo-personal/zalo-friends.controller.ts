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
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  ListZaloFriendsDto,
  UpdateZaloFriendTagsDto,
  ZaloFriendScopeDto,
} from './dto/zalo-friends.dto';
import { ZaloFriendsService } from './zalo-friends.service';
import { ZaloPersonalThrottlerGuard } from './zalo-personal-throttler.guard';

@Controller('integrations/zalo-personal/friends')
@UseGuards(JwtAuthGuard)
export class ZaloFriendsController {
  constructor(private readonly friends: ZaloFriendsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: ListZaloFriendsDto,
  ) {
    return this.friends.list(user.id, dto);
  }

  @Post('sync')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ZaloPersonalThrottlerGuard)
  @SkipThrottle({
    'zalo-personal-connect': true,
    'zalo-personal-search': true,
    'zalo-personal-profile': true,
    'zalo-personal-friend-request': true,
  })
  @Throttle({ 'zalo-personal-friend-sync': { limit: 3, ttl: 60000 } })
  sync(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ZaloFriendScopeDto,
  ) {
    return this.friends.startSync(user.id, dto.accountId);
  }

  @Get('sync-status')
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: ZaloFriendScopeDto,
  ) {
    return this.friends.syncStatus(user.id, dto.accountId);
  }

  @Get(':id')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.friends.detail(user.id, id);
  }

  @Patch(':id/tags')
  tags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateZaloFriendTagsDto,
  ) {
    return this.friends.setTags(user.id, id, dto);
  }
}
