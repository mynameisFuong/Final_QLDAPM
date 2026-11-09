import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { FacebookService } from '../facebook/facebook.service';
import { ConnectTokenDto } from './dto/connect-token.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { FbTokenService } from './fb-token.service';

// Protected by the global JwtAuthGuard (see AuthModule).
@Controller('facebook/token')
export class FbTokenController {
  constructor(
    private readonly fbTokenService: FbTokenService,
    private readonly facebookService: FacebookService,
  ) {}

  @Post()
  connect(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectTokenDto,
  ) {
    return this.fbTokenService.connect(user.id, dto);
  }

  /**
   * Returns the caller's own decrypted Facebook access token, or 401
   * FACEBOOK_TOKEN_EXPIRED if it is missing/expired/invalid.
   *
   * This is what replaced FACEBOOK_GRAPH_API_TOKEN: the Next.js route
   * handlers (server-side only) call this to obtain a token scoped to the
   * signed-in user before talking to the Graph API. It only ever returns the
   * caller's OWN token — never another user's — and the value must never be
   * forwarded to the browser.
   */
  @Get('access-token')
  async accessToken(@CurrentUser() user: AuthenticatedUser) {
    return {
      accessToken: await this.facebookService.getValidAccessToken(user.id),
    };
  }

  /**
   * Same idea as `access-token`, but the PAGE's own token — needed to call
   * the Send API's `/me/messages` directly as that page, not as the user.
   * Gated by `canReplyMessage` on this exact page, same as actually sending.
   */
  @Get('pages/:pageId/access-token')
  async pageAccessToken(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId') pageId: string,
  ) {
    return {
      accessToken: await this.fbTokenService.getPageAccessTokenForReply(
        user.id,
        pageId,
      ),
    };
  }

  /**
   * Cached status: reads isValid/expiresAt from the stored row, no Graph API
   * call. Prefer this for routine polling (e.g. the Settings page) — see
   * getStatus() below for the live-verify variant.
   */
  @Get('status/cached')
  statusCached(@CurrentUser() user: AuthenticatedUser) {
    return this.fbTokenService.getCachedStatus(user.id);
  }

  /** Live status: re-verifies the token against Facebook's debug_token. */
  @Get('status')
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.fbTokenService.getStatus(user.id);
  }

  @Put('refresh')
  refresh(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RefreshTokenDto,
  ) {
    return this.fbTokenService.refresh(user.id, dto);
  }
}
