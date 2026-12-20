import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Headers,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Request } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { AuthService } from './auth.service';
import { LocalMcpTokenDto } from './dto/local-mcp-token.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { RequestPasswordResetOtpDto } from './dto/request-password-reset-otp.dto';
import { RequestRegisterOtpDto } from './dto/request-register-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { McpTokenService } from './mcp-token.service';
import { CreateMcpTokenDto, RevokeMcpTokenDto } from './dto/mcp-token.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly mcpTokens: McpTokenService,
  ) {}

  @Post('mcp-tokens')
  @HttpCode(HttpStatus.OK)
  createMcpToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateMcpTokenDto,
  ) {
    return this.mcpTokens.create(user.id, dto);
  }

  @Post('mcp-tokens/revoke')
  @HttpCode(HttpStatus.OK)
  revokeMcpToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RevokeMcpTokenDto,
  ) {
    return this.mcpTokens.revoke(user.id, dto.id);
  }

  @Public()
  @Post('mcp/introspect')
  @HttpCode(HttpStatus.OK)
  introspectMcp(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.mcpTokens.introspect(authorization, body);
  }

  @Public()
  @Post('mcp/exchange')
  @HttpCode(HttpStatus.OK)
  exchangeMcp(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.mcpTokens.exchange(authorization, body);
  }

  @Public()
  @UseGuards(LocalAuthGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.login(user);
  }

  @Post('local-mcp-token')
  @HttpCode(HttpStatus.OK)
  localMcpToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: LocalMcpTokenDto,
    @Req() request: Request,
  ) {
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
        request.socket.remoteAddress ?? '',
      )
    )
      throw new NotFoundException();
    return this.authService.issueLocalMcpToken(user.id, dto);
  }

  @Public()
  @Post('register/request-otp')
  @HttpCode(HttpStatus.OK)
  requestRegisterOtp(
    @Body() dto: RequestRegisterOtpDto,
    @Req() request: Request,
  ) {
    return this.authService.requestRegisterOtp(dto, request.ip);
  }

  @Public()
  @Post('register/verify')
  verifyRegisterOtp(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('forgot-password/request-otp')
  @HttpCode(HttpStatus.OK)
  requestPasswordResetOtp(
    @Body() dto: RequestPasswordResetOtpDto,
    @Req() request: Request,
  ) {
    return this.authService.requestPasswordResetOtp(dto, request.ip);
  }

  @Public()
  @Post('forgot-password/reset')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  /** Public: identity here comes from possessing the refresh token itself, not from a (possibly already-expired) access token. */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto);
  }
}
