import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { FacebookService } from '../facebook/facebook.service';
import { FbTokenService } from '../fb-token/fb-token.service';
import { ConnectFacebookTokenDto } from './dto/connect-facebook-token.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { SettingsService } from './settings.service';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';

/**
 * Everything the Settings page needs. Mounted under the global `api/v1`
 * prefix, so the live paths are /api/v1/settings/*.
 *
 * Protected by the global JwtAuthGuard: every handler acts on the calling
 * user only — there is no userId in any path, so one user can never read or
 * mutate another's settings.
 */
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly facebookService: FacebookService,
    private readonly fbTokenService: FbTokenService,
  ) {}

  // ---------------------------------------------------------------- Facebook

  /** Link status only — deliberately never returns the access token. */
  @Get('facebook')
  getFacebook(@CurrentUser() user: AuthenticatedUser) {
    return this.facebookService.getLinkStatus(user.id);
  }

  /**
   * Starts the OAuth redirect flow. Returns the Facebook dialog URL for the
   * client to navigate to (the client can't build it: it needs the app id and
   * a server-stored CSRF state).
   */
  @Get('facebook/authorize-url')
  getAuthorizeUrl(@CurrentUser() user: AuthenticatedUser) {
    return this.fbTokenService.createAuthorizationUrl(user.id);
  }

  /**
   * Second way in, alongside the OAuth redirect: the user pastes a Facebook
   * User Access Token directly. Same downstream handling as OAuth — the token
   * is exchanged for a long-lived one, the profile is resolved and the Pages
   * are synced — so the two paths can't drift apart.
   *
   * Upserts, so this doubles as "update my token" for an already-linked
   * account without disconnecting first.
   */
  @Post('facebook/token')
  @HttpCode(HttpStatus.OK)
  connectToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConnectFacebookTokenDto,
  ) {
    return this.fbTokenService.connect(user.id, {
      userAccessToken: dto.userAccessToken,
    });
  }

  @Delete('facebook/disconnect')
  @HttpCode(HttpStatus.OK)
  disconnect(@CurrentUser() user: AuthenticatedUser) {
    return this.facebookService.disconnect(user.id);
  }

  // ------------------------------------------------------------- Preferences

  @McpScope('preferences:read')
  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.getPreferences(user.id);
  }

  @McpScope('preferences:write')
  @Put('preferences')
  updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.settingsService.updatePreferences(user.id, dto);
  }
}
