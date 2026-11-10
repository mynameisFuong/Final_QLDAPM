import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ZaloFileService } from './zalo-file.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import {
  SendZaloContactCardDto,
  SendZaloPresetDto,
  SendZaloRichTextDto,
} from './dto/zalo-composer.dto';
import { ZaloComposerService } from './zalo-composer.service';

@Controller('inbox/zalo')
export class ZaloComposerController {
  constructor(
    private readonly composer: ZaloComposerService,
    private readonly files: ZaloFileService,
  ) {}

  @Get('messages/:messageId/file-metadata')
  metadata(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) id: string,
  ) {
    return this.files.metadata(user.id, id);
  }

  @Get('messages/:messageId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('messageId', ParseUUIDPipe) id: string,
  ) {
    return this.files.download(user.id, id);
  }

  @Post('conversations/:conversationId/contact-card')
  @HttpCode(200)
  sendCard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: SendZaloContactCardDto,
  ) {
    return this.composer.sendCard(user.id, id, dto);
  }

  @Post('conversations/:conversationId/rich-text')
  @HttpCode(200)
  sendRichText(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: SendZaloRichTextDto,
  ) {
    return this.composer.sendRichText(user.id, id, dto);
  }

  @Get('composer-presets')
  listPresets(@CurrentUser() user: AuthenticatedUser) {
    return this.composer.listPresets(user.id);
  }

  @Post('conversations/:conversationId/presets')
  @HttpCode(200)
  sendPreset(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', ParseUUIDPipe) id: string,
    @Body() dto: SendZaloPresetDto,
  ) {
    return this.composer.sendPreset(user.id, id, dto);
  }
}
