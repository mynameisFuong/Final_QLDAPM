import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ZaloFriendScopeDto } from './dto/zalo-friends.dto';
import { ZaloFriendsService } from './zalo-friends.service';
import { JOURNAL_PROVIDER, JournalProvider } from './zalo-journal.provider';

export class JournalResourceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  id: string;
}

@Controller('integrations/zalo-personal/journal')
@UseGuards(JwtAuthGuard)
export class ZaloJournalController {
  constructor(
    private readonly friends: ZaloFriendsService,
    @Inject(JOURNAL_PROVIDER) private readonly journal: JournalProvider,
  ) {}

  @Get()
  async feed(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: ZaloFriendScopeDto,
  ) {
    return {
      capabilities: this.journal.capabilities,
      ...(await this.journal.readFeed(await this.context(user.id, dto))),
    };
  }

  @Get('users/:id/posts')
  async posts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: ZaloFriendScopeDto,
    @Param() resource: JournalResourceDto,
  ) {
    return {
      capabilities: this.journal.capabilities,
      ...(await this.journal.readUserPosts(
        await this.context(user.id, dto),
        resource.id,
      )),
    };
  }

  @Get('posts/:id/media')
  async media(
    @CurrentUser() user: AuthenticatedUser,
    @Query() dto: ZaloFriendScopeDto,
    @Param() resource: JournalResourceDto,
  ) {
    return {
      capabilities: this.journal.capabilities,
      ...(await this.journal.readPostMedia(
        await this.context(user.id, dto),
        resource.id,
      )),
    };
  }

  private async context(userId: string, dto: ZaloFriendScopeDto) {
    const accounts = await this.friends.accessibleAccounts(
      userId,
      dto.accountId,
    );
    return { userId, accountIds: accounts.map((account) => account.id) };
  }
}
