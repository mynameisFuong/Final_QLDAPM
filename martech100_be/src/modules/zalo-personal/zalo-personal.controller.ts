import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ConnectZaloPersonalDto } from './dto/connect-zalo-personal.dto';
import { SearchZaloContactDto } from './dto/search-zalo-contact.dto';
import { SendZaloFriendRequestDto } from './dto/send-zalo-friend-request.dto';
import { ZaloPersonalService } from './zalo-personal.service';
import { ZaloPersonalThrottlerGuard } from './zalo-personal-throttler.guard';

@Controller('integrations/zalo-personal')
@UseGuards(JwtAuthGuard)
export class ZaloPersonalController {
  constructor(private readonly zaloPersonal: ZaloPersonalService) {}

  /** Summary of the single most relevant nick, for the connect card. */
  @Get()
  getConnectionStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.zaloPersonal.getConnectionStatus(user.id);
  }

  /** Every nick this user has linked, plus how many more they may link. */
  @Get('accounts')
  listAccounts(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-zalo-org') orgId?: string,
  ) {
    return orgId && !user.delegated
      ? this.zaloPersonal.listAccounts(user.id, { orgId })
      : this.zaloPersonal.listAccounts(user.id);
  }

  /** One nick's state — what the QR modal polls while a scan is pending. */
  @Get('accounts/:accountId')
  getAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.getAccount(user.id, accountId);
  }

  /** Search is POST so a private phone number never appears in an access URL. */
  @Post('accounts/:accountId/contacts/search')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ZaloPersonalThrottlerGuard)
  @SkipThrottle({
    'zalo-personal-friend-sync': true,
    'zalo-personal-connect': true,
    'zalo-personal-profile': true,
    'zalo-personal-friend-request': true,
  })
  @Throttle({ 'zalo-personal-search': { limit: 10, ttl: 60_000 } })
  searchContact(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: SearchZaloContactDto,
  ) {
    return this.zaloPersonal.searchContactByPhone(
      user.id,
      accountId,
      dto.phone,
    );
  }

  @Get('accounts/:accountId/contacts/:contactUserId/profile')
  @UseGuards(ZaloPersonalThrottlerGuard)
  @SkipThrottle({
    'zalo-personal-friend-sync': true,
    'zalo-personal-connect': true,
    'zalo-personal-search': true,
    'zalo-personal-friend-request': true,
  })
  @Throttle({ 'zalo-personal-profile': { limit: 30, ttl: 60_000 } })
  getContactProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contactUserId') contactUserId: string,
  ) {
    return this.zaloPersonal.getContactProfile(
      user.id,
      accountId,
      contactUserId,
    );
  }

  @Post('accounts/:accountId/contacts/:contactUserId/friend-request')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ZaloPersonalThrottlerGuard)
  @SkipThrottle({
    'zalo-personal-friend-sync': true,
    'zalo-personal-connect': true,
    'zalo-personal-search': true,
    'zalo-personal-profile': true,
  })
  @Throttle({ 'zalo-personal-friend-request': { limit: 3, ttl: 60_000 } })
  sendFriendRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contactUserId') contactUserId: string,
    @Body() dto: SendZaloFriendRequestDto,
  ) {
    return this.zaloPersonal.sendFriendRequest(
      user.id,
      accountId,
      contactUserId,
      dto.message,
    );
  }

  @Get('accounts/:accountId/friend-requests/received')
  listReceivedFriendRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.listReceivedFriendRequests(user.id, accountId);
  }

  @Post('accounts/:accountId/contacts/:contactUserId/friend-request/accept')
  @HttpCode(HttpStatus.OK)
  acceptFriendRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contactUserId') contactUserId: string,
  ) {
    return this.zaloPersonal.acceptFriendRequest(
      user.id,
      accountId,
      contactUserId,
    );
  }

  @Post('accounts/:accountId/contacts/:contactUserId/friend-request/reject')
  @HttpCode(HttpStatus.OK)
  rejectFriendRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contactUserId') contactUserId: string,
  ) {
    return this.zaloPersonal.rejectFriendRequest(
      user.id,
      accountId,
      contactUserId,
    );
  }

  @Delete('accounts/:accountId/friends/:contactUserId')
  @HttpCode(HttpStatus.OK)
  removeFriend(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contactUserId') contactUserId: string,
  ) {
    return this.zaloPersonal.removeFriend(user.id, accountId, contactUserId);
  }

  @Post('connect')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ZaloPersonalThrottlerGuard)
  @SkipThrottle({
    'zalo-personal-friend-sync': true,
    'zalo-personal-search': true,
    'zalo-personal-profile': true,
    'zalo-personal-friend-request': true,
  })
  @Throttle({ 'zalo-personal-connect': { limit: 5, ttl: 60_000 } })
  connect(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectZaloPersonalDto,
  ) {
    return dto.accountId
      ? this.zaloPersonal.connect(user.id, dto.accountId)
      : this.zaloPersonal.connect(user.id);
  }

  /**
   * Forces an immediate reconnect attempt for one nick (e.g. shown as
   * "error"/"expired" on the card) instead of waiting for the automatic
   * event-driven recovery. Fails with a clear message if the stored
   * session is actually dead and the nick needs a fresh QR scan.
   */
  @Post('accounts/:accountId/reconnect')
  @HttpCode(HttpStatus.OK)
  reconnectAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.reconnectAccount(user.id, accountId);
  }

  /**
   * Re-pulls name/avatar for an already-connected nick straight from Zalo —
   * for a profile that changed since login, which `reconnect` won't touch
   * (it no-ops once already connected).
   */
  @Post('accounts/:accountId/refresh')
  @HttpCode(HttpStatus.OK)
  refreshAccountProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.refreshAccountProfile(user.id, accountId);
  }

  /** Unlinks one nick, leaving the user's other nicks connected. */
  @Delete('accounts/:accountId')
  @HttpCode(HttpStatus.OK)
  disconnectAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.zaloPersonal.disconnectAccount(user.id, accountId);
  }

  /** Unlinks every nick. */
  @Delete()
  @HttpCode(HttpStatus.OK)
  disconnect(@CurrentUser() user: AuthenticatedUser) {
    return this.zaloPersonal.disconnect(user.id);
  }
}
