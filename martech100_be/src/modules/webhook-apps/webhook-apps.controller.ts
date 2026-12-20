import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { CreateWebhookAppDto } from './dto/create-webhook-app.dto';
import { CreateWebhookDto } from './dto/create-webhook.dto';
import { UpdateWebhookAppDto } from './dto/update-webhook-app.dto';
import { UpdateWebhookDto } from './dto/update-webhook.dto';
import { WebhookAppsService } from './webhook-apps.service';
import { WEBHOOK_EVENT_TYPES } from './webhook-event-types';

/** Protected by the global JwtAuthGuard. Ownership of an app/webhook is checked per-row in the service. */
@Controller('webhook-apps')
export class WebhookAppsController {
  constructor(private readonly webhookApps: WebhookAppsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateWebhookAppDto,
  ) {
    return this.webhookApps.create(user.id, dto);
  }

  @McpScope('webhooks:read')
  @Get()
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.webhookApps.listMine(user.id, selectedMcpOrg(user));
  }

  // Must be declared before `:id` so it isn't swallowed as a param route.
  @McpScope('webhooks:read')
  @Get('event-types')
  listEventTypes() {
    return WEBHOOK_EVENT_TYPES;
  }

  @McpScope('webhooks:read')
  @Get(':id')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.webhookApps.getOne(user.id, id, selectedMcpOrg(user));
  }

  @Patch(':id')
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateWebhookAppDto,
  ) {
    return this.webhookApps.rename(user.id, id, dto.name);
  }

  @Post(':id/regenerate-secret')
  regenerateSecret(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.webhookApps.regenerateSecret(user.id, id);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.webhookApps.remove(user.id, id);
  }

  @Post(':id/webhooks')
  createWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateWebhookDto,
  ) {
    return this.webhookApps.createWebhook(user.id, id, dto);
  }

  @McpScope('webhooks:read')
  @Get(':id/webhooks')
  listWebhooks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.webhookApps.listWebhooks(user.id, id, selectedMcpOrg(user));
  }

  @Patch(':id/webhooks/:webhookId')
  updateWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('webhookId') webhookId: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhookApps.updateWebhook(user.id, id, webhookId, dto);
  }

  @Delete(':id/webhooks/:webhookId')
  removeWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('webhookId') webhookId: string,
  ) {
    return this.webhookApps.removeWebhook(user.id, id, webhookId);
  }
}
