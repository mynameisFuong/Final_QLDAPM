import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ZaloGraphApiException } from './zalo-graph.exceptions';
import { ZaloOAuthCallbackQueryDto } from './dto/oauth-callback-query.dto';
import {
  ZaloOAuthService,
  ZaloOAuthStateInvalidException,
} from './zalo-oauth.service';

@Controller('integrations/zalo-oauth')
export class ZaloOAuthController {
  constructor(private readonly oauth: ZaloOAuthService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  getConnectionStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.getConnectionStatus(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('oauth/start')
  @HttpCode(HttpStatus.OK)
  async startOAuth(@CurrentUser() user: AuthenticatedUser) {
    return {
      authorizationUrl: await this.oauth.createAuthorizationUrl(user.id),
    };
  }

  @Public()
  @Get('oauth/callback')
  async oauthCallback(
    @Query() query: ZaloOAuthCallbackQueryDto,
    @Res() response: Response,
  ) {
    try {
      if (query.error) {
        await this.oauth.handleDeniedCallback(query.state ?? '');
        return this.respond(response, 'error', 'zalo_permission_denied');
      }
      await this.oauth.handleCallback(query.code ?? '', query.state ?? '');
      return this.respond(response, 'connected');
    } catch (error) {
      if (
        error instanceof ZaloGraphApiException &&
        error.zaloErrorCode === -501
      ) {
        return this.respond(response, 'error', 'zalo_api_501');
      }
      const code =
        error instanceof ZaloOAuthStateInvalidException
          ? 'zalo_state_invalid'
          : 'zalo_oauth_failed';
      return this.respond(response, 'error', code);
    }
  }

  @UseGuards(JwtAuthGuard)
  @Delete()
  @HttpCode(HttpStatus.OK)
  async disconnect(@CurrentUser() user: AuthenticatedUser) {
    await this.oauth.disconnect(user.id);
    return { connected: false };
  }

  private respond(
    response: Response,
    result: 'connected' | 'error',
    errorCode?: string,
  ) {
    const redirectUrl = this.oauth.buildResultRedirect(result, errorCode);
    if (redirectUrl) {
      return response.redirect(302, redirectUrl);
    }
    return response
      .status(result === 'connected' ? HttpStatus.OK : HttpStatus.BAD_REQUEST)
      .json(
        result === 'connected' ? { connected: true } : { error: errorCode },
      );
  }
}
