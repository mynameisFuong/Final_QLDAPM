import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  Sse,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { localDemoDatabaseEnabled } from '../../common/local-demo-database';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';
import {
  ImportZaloBulkDto,
  BulkPageDto,
  BulkRecipientsDto,
  ScheduleBulkDto,
  CancelBulkDto,
  BulkApprovalIntentDto,
  CreateBulkApprovalDto,
} from './zalo-bulk.dto';
import { ZaloBulkService } from './zalo-bulk.service';
import { BulkSchemaInterceptor } from './zalo-bulk-schema';
import {
  BulkWorkbookUpload,
  ZaloBulkWorkbookService,
} from './zalo-bulk-workbook.service';
import { BULK_MAX_UPLOAD } from './zalo-bulk.types';
import { ZaloBulkThrottlerGuard } from './zalo-bulk-throttler.guard';

const IMPORT_TEXT_FIELDS = 7;
const IMPORT_FILES = 1;

@Injectable()
class CampaignAdminGuard implements CanActivate {
  constructor(private readonly bulk: ZaloBulkService) {}
  async canActivate(ctx: ExecutionContext) {
    const user = ctx.switchToHttp().getRequest().user;
    if (user?.role === 'admin') return true;
    return (
      !!user &&
      !user.delegated &&
      !!(await this.bulk.isCampaignAdmin?.(user.id))
    );
  }
}

@Controller('zalo-personal/bulk-campaigns')
@UseGuards(JwtAuthGuard, CampaignAdminGuard, ZaloBulkThrottlerGuard)
@UseInterceptors(BulkSchemaInterceptor)
export class ZaloBulkController {
  constructor(
    private readonly bulk: ZaloBulkService,
    private readonly workbook: ZaloBulkWorkbookService,
    private readonly personal: ZaloPersonalService,
  ) {}

  @Get('accounts')
  async accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-zalo-org') orgId?: string,
  ) {
    const result =
      orgId && !user.delegated
        ? await this.personal.listAccounts(user.id, { orgId })
        : await this.personal.listAccounts(user.id);
    const demos = new Set(
      (await this.bulk.localDemoAccounts(user.id)).map((account) => account.id),
    );
    return {
      ...result,
      accounts: result.accounts
        .filter(
          (account) =>
            !localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO') ||
            demos.has(account.accountId),
        )
        .map((account) =>
          demos.has(account.accountId)
            ? {
                ...account,
                connected: true,
                usable: true,
                status: 'connected',
                authRequired: false,
                demo: true,
              }
            : account,
        ),
    };
  }

  @Get('template')
  async template(@Res() response: Response) {
    return this.download(
      response,
      'zalo-bulk-template.xlsx',
      await this.workbook.template(),
    );
  }

  @Get('queue')
  @Header('Cache-Control', 'private, no-store')
  queue(@CurrentUser() user: AuthenticatedUser) {
    return this.bulk.queue(user.id);
  }

  @Post('import')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: BULK_MAX_UPLOAD,
        files: IMPORT_FILES,
        fields: IMPORT_TEXT_FIELDS,
        parts: IMPORT_FILES + IMPORT_TEXT_FIELDS + 1,
        fieldSize: 16_384 * (String(2_147_483_647).length + 1) + 1,
      },
    }),
  )
  async import(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ImportZaloBulkDto,
    @UploadedFile() file: BulkWorkbookUpload | undefined,
    @Res({ passthrough: true }) response: Response,
    @Headers('x-zalo-org') orgId?: string,
  ) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    response.once('close', abort);
    try {
      return orgId && !user.delegated
        ? await this.bulk.import(user.id, dto, file, controller.signal, orgId)
        : await this.bulk.import(user.id, dto, file, controller.signal);
    } finally {
      response.off('close', abort);
    }
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query() page: BulkPageDto) {
    return this.bulk.list(user.id, page);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.summary(user.id, id);
  }

  @Post(':id/start')
  @HttpCode(200)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.start(user.id, id, 'DRAFT');
  }

  @Post(':id/approval-preview')
  @HttpCode(200)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  approvalPreview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BulkApprovalIntentDto,
  ) {
    return this.bulk.previewApproval(user.id, id, dto);
  }

  @Post(':id/approvals')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateBulkApprovalDto,
  ) {
    return this.bulk.createApproval(user.id, id, dto);
  }

  private delegatedApproval(user: AuthenticatedUser, approvalId?: string) {
    if (!user.delegated) return undefined;
    if (!approvalId || !user.delegated.orgId)
      throw new ForbiddenException({ error: 'BULK_APPROVAL_REQUIRED' });
    return { id: approvalId, orgId: user.delegated.orgId };
  }

  @McpScope('campaigns:write')
  @Post(':id/schedule')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  schedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleBulkDto,
  ) {
    return user.delegated
      ? this.bulk.schedule(
          user.id,
          id,
          dto.scheduledAt,
          this.delegatedApproval(user, dto.approvalId),
        )
      : this.bulk.schedule(user.id, id, dto.scheduledAt);
  }

  @Post(':id/unschedule')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  unschedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.unschedule(user.id, id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.start(user.id, id, 'PAUSED');
  }

  @Post(':id/pause')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  pause(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.pause(user.id, id);
  }

  @McpScope('campaigns:write')
  @Post(':id/cancel')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto?: CancelBulkDto,
  ) {
    return user.delegated
      ? this.bulk.cancel(
          user.id,
          id,
          this.delegatedApproval(user, dto?.approvalId),
        )
      : this.bulk.cancel(user.id, id);
  }

  @Get(':id/recipients')
  @Header('Cache-Control', 'private, no-store')
  recipients(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() page: BulkRecipientsDto,
  ) {
    return this.bulk.recipients(user.id, id, page);
  }

  @Get(':id/recipients/:recipientId/messages')
  @Header('Cache-Control', 'private, no-store')
  messages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string,
    @Query() page: BulkPageDto,
  ) {
    return this.bulk.messages(user.id, id, recipientId, page);
  }

  @Get(':id/assets/:assetId')
  async asset(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Res() response: Response,
  ) {
    const asset = await this.bulk.asset(user.id, id, assetId);
    response.setHeader('Content-Type', asset.contentType);
    response.setHeader('Content-Disposition', 'inline');
    response.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; sandbox",
    );
    return response.send(asset.data);
  }

  @Get(':id/source')
  async source(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ) {
    const source = await this.bulk.source(user.id, id);
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(source.fileName)}`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return response.send(source.data);
  }

  @Get(':id/export')
  async export(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    response.once('close', abort);
    try {
      const buffer = await this.bulk.export(user.id, id, controller.signal);
      if (!response.destroyed)
        return this.download(response, `zalo-bulk-${id}.xlsx`, buffer);
    } catch (error) {
      if (!response.destroyed) throw error;
    } finally {
      response.off('close', abort);
    }
  }

  @Sse(':id/events')
  @Header('Cache-Control', 'private, no-cache, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  stream(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('last-event-id') cursor?: string,
    @Query('after') after?: string,
    @Query('mode') mode?: string,
  ) {
    return this.bulk.stream(user.id, id, cursor ?? after, mode === 'state');
  }

  private download(response: Response, filename: string, buffer: Buffer) {
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return response.send(buffer);
  }
}
