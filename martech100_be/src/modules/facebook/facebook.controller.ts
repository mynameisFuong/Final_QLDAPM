import { facebookLoopback } from './facebook-local-callback';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { CreatePageAccessRequestDto } from './dto/page-access-request.dto';
import { CreateFacebookPagePostDto } from './dto/create-facebook-page-post.dto';
import { CreateFacebookMultiPagePostDto } from './dto/create-facebook-multi-page-post.dto';
import { OAuthCallbackQueryDto } from '../fb-token/dto/oauth-callback-query.dto';
import {
  FacebookOAuthService,
  FacebookOAuthStateInvalidException,
} from './facebook-oauth.service';
import { PageAccessService } from './page-access.service';
import {
  FacebookPagePostService,
  MAX_VIDEO_BYTES,
  PagePostMediaFile,
} from './facebook-page-post.service';
import { FacebookService } from './facebook.service';

@Controller('facebook')
export class FacebookController {
  constructor(
    private readonly oauth: FacebookOAuthService,
    private readonly pageAccess: PageAccessService,
    private readonly pagePosts: FacebookPagePostService,
    @Optional() private readonly facebookService?: FacebookService,
  ) {}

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
    @Query() query: OAuthCallbackQueryDto,
    @Res() response: Response,
  ) {
    const loopback = facebookLoopback(query);
    if (loopback) {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Referrer-Policy', 'no-referrer');
      return response.redirect(302, loopback);
    }
    try {
      if (query.error) {
        const alreadyConnected = await this.oauth.handleDeniedCallback(
          query.state ?? '',
        );
        return response.redirect(
          302,
          alreadyConnected
            ? this.oauth.buildResultRedirect('connected')
            : this.oauth.buildResultRedirect(
                'error',
                'facebook_permission_denied',
              ),
        );
      }
      await this.oauth.handleCallback(query.code ?? '', query.state ?? '');
      return response.redirect(
        302,
        this.oauth.buildResultRedirect('connected'),
      );
    } catch (error) {
      const code =
        error instanceof FacebookOAuthStateInvalidException
          ? 'facebook_state_invalid'
          : 'facebook_oauth_failed';
      return response.redirect(
        302,
        this.oauth.buildResultRedirect('error', code),
      );
    }
  }

  @Get('oauth/authorize')
  async authorize(@CurrentUser() user: AuthenticatedUser) {
    const url = await this.oauth.createAuthorizationUrl(user.id);
    return { url, state: new URL(url).searchParams.get('state') };
  }

  @UseGuards(JwtAuthGuard)
  @Delete('connection')
  @HttpCode(HttpStatus.OK)
  disconnect(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.disconnect(user.id);
  }

  /**
   * The frontend's Settings page polls this (via its `/api/facebook/status`
   * BFF route) to decide whether to show "connected" or the connect button.
   */
  @UseGuards(JwtAuthGuard)
  // NOTE: not `token/status` — that path collides with FbTokenController's
  // (legacy, single-pasted-token) status route, which is registered first in
  // AppModule and silently wins, so a handler at that exact path here would
  // never actually be reached.
  @Get('connection/status')
  connectionStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.getConnectionStatus(user.id);
  }

  /**
   * Every teammate's ACTIVE Facebook connection in the caller's workspace,
   * not just the caller's own — for the Settings page to show "Khương has
   * already connected" instead of looking disconnected to every other
   * member of the same org.
   */
  @UseGuards(JwtAuthGuard)
  @Get('connections')
  listConnections(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.listWorkspaceConnections(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('pages/discover')
  @HttpCode(HttpStatus.OK)
  discoverPages(@CurrentUser() user: AuthenticatedUser) {
    return this.oauth.discoverPages(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('available-pages')
  availablePages(@CurrentUser() user: AuthenticatedUser) {
    return this.pageAccess.getAvailablePages(user.id);
  }

  /**
   * System-wide connected-page count (not scoped to the caller's own
   * `FacebookConnection`) — for shared summary views like the Platform Hub,
   * where "is Facebook connected" shouldn't depend on which teammate
   * happened to run the OAuth flow. See `countConnectedPages` for why.
   */
  @UseGuards(JwtAuthGuard)
  @Get('connected-pages-count')
  async connectedPagesCount() {
    return { count: await this.pageAccess.countConnectedPages() };
  }

  @UseGuards(JwtAuthGuard)
  @Post('page-access/request')
  requestPageAccess(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePageAccessRequestDto,
  ) {
    return this.pageAccess.requestAccess(user.id, dto.pageIds);
  }

  @UseGuards(JwtAuthGuard)
  @Get('page-access/my-requests')
  myPageAccessRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.pageAccess.getMyRequests(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Post('pages/:pageId/posts')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_BYTES } }),
  )
  createPagePost(
    @CurrentUser() user: AuthenticatedUser,
    @Param('pageId', new ParseUUIDPipe({ version: '4' })) pageId: string,
    @Body() dto: CreateFacebookPagePostDto,
    @UploadedFile() file?: PagePostMediaFile,
  ) {
    return this.pagePosts.createPost(user.id, pageId, dto.message, file);
  }

  @UseGuards(JwtAuthGuard)
  @Post('pages/posts/bulk')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_BYTES } }),
  )
  createMultiPagePost(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateFacebookMultiPagePostDto,
    @UploadedFile() file?: PagePostMediaFile,
  ) {
    return this.pagePosts.createMultiPagePost(
      user.id,
      dto.pageIds,
      dto.message,
      file,
    );
  }

  @Public()
  @Get('pages/:pageId/avatar')
  async getPageAvatar(
    @Param('pageId') pageId: string,
    @Res() response: Response,
  ) {
    const avatar = await this.facebookService?.getPageAvatar(pageId);
    if (!avatar) {
      return response.status(HttpStatus.NOT_FOUND).end();
    }
    response.setHeader('Content-Type', avatar.contentType);
    response.setHeader(
      'Cache-Control',
      'public, max-age=3600, stale-while-revalidate=86400',
    );
    return response.send(avatar.buffer);
  }

  @Public()
  @Get('posts/:postId/media')
  async getPostMedia(
    @Param('postId') postId: string,
    @Res() response: Response,
  ) {
    const media = await this.facebookService?.getPostMedia(postId);
    if (!media) {
      return response.status(HttpStatus.NOT_FOUND).end();
    }
    response.setHeader('Content-Type', media.contentType);
    response.setHeader(
      'Cache-Control',
      'public, max-age=3600, stale-while-revalidate=86400',
    );
    return response.send(media.buffer);
  }
}
