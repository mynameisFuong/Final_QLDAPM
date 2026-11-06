import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateWebhookAppDto } from './dto/create-webhook-app.dto';
import { CreateWebhookDto } from './dto/create-webhook.dto';
import { UpdateWebhookDto } from './dto/update-webhook.dto';
import { WebhookScopeService } from './webhook-scope.service';

function generateAppId(): string {
  return `app_${randomBytes(12).toString('hex')}`;
}

function generateAppSecret(): string {
  return `whsec_${randomBytes(24).toString('hex')}`;
}

const ORGANIZATION_SELECT = {
  organization: { select: { id: true, name: true } },
} as const;

@Injectable()
export class WebhookAppsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: WebhookScopeService,
  ) {}

  /** A user may register any number of apps — no cap. */
  async create(userId: string, dto: CreateWebhookAppDto) {
    if (dto.orgId) await this.scope.assertAdminOf(userId, dto.orgId);
    return this.prisma.webhookApp.create({
      data: {
        userId,
        orgId: dto.orgId ?? null,
        name: dto.name,
        appId: generateAppId(),
        appSecret: generateAppSecret(),
      },
      include: ORGANIZATION_SELECT,
    });
  }

  /** The caller's own apps plus the apps of every org they administer. */
  listMine(userId: string) {
    return this.prisma.webhookApp.findMany({
      where: {
        OR: [
          { userId },
          { organization: { members: { some: { userId, role: 'ADMIN' } } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { webhooks: true } },
        ...ORGANIZATION_SELECT,
      },
    });
  }

  /**
   * Throws unless the caller owns the app outright, or it belongs to an org
   * they administer.
   */
  private async getOwnedApp(userId: string, appId: string) {
    const app = await this.prisma.webhookApp.findUnique({
      where: { id: appId },
      include: ORGANIZATION_SELECT,
    });
    if (!app) throw new NotFoundException('Không tìm thấy app.');
    if (
      app.userId !== userId &&
      !(app.orgId && (await this.scope.isAdminOf(userId, app.orgId)))
    )
      throw new ForbiddenException('Bạn không có quyền với app này.');
    return app;
  }

  async getOne(userId: string, appId: string) {
    const app = await this.getOwnedApp(userId, appId);
    const webhooks = await this.prisma.webhook.findMany({
      where: { appId: app.id },
      orderBy: { createdAt: 'desc' },
    });
    return { ...app, webhooks };
  }

  async rename(userId: string, appId: string, name: string) {
    await this.getOwnedApp(userId, appId);
    return this.prisma.webhookApp.update({
      where: { id: appId },
      data: { name },
      include: ORGANIZATION_SELECT,
    });
  }

  async regenerateSecret(userId: string, appId: string) {
    await this.getOwnedApp(userId, appId);
    return this.prisma.webhookApp.update({
      where: { id: appId },
      data: { appSecret: generateAppSecret() },
      include: ORGANIZATION_SELECT,
    });
  }

  async remove(userId: string, appId: string) {
    await this.getOwnedApp(userId, appId);
    await this.prisma.webhookApp.delete({ where: { id: appId } });
    return { id: appId, deleted: true };
  }

  async createWebhook(userId: string, appId: string, dto: CreateWebhookDto) {
    await this.getOwnedApp(userId, appId);
    return this.prisma.webhook.create({
      data: {
        appId,
        url: dto.url,
        events: dto.events,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async listWebhooks(userId: string, appId: string) {
    await this.getOwnedApp(userId, appId);
    return this.prisma.webhook.findMany({
      where: { appId },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async getOwnedWebhook(
    userId: string,
    appId: string,
    webhookId: string,
  ) {
    await this.getOwnedApp(userId, appId);
    const webhook = await this.prisma.webhook.findUnique({
      where: { id: webhookId },
    });
    if (!webhook || webhook.appId !== appId) {
      throw new NotFoundException('Không tìm thấy webhook.');
    }
    return webhook;
  }

  async updateWebhook(
    userId: string,
    appId: string,
    webhookId: string,
    dto: UpdateWebhookDto,
  ) {
    await this.getOwnedWebhook(userId, appId, webhookId);
    return this.prisma.webhook.update({
      where: { id: webhookId },
      data: {
        ...(dto.url !== undefined ? { url: dto.url } : {}),
        ...(dto.events !== undefined ? { events: dto.events } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async removeWebhook(userId: string, appId: string, webhookId: string) {
    await this.getOwnedWebhook(userId, appId, webhookId);
    await this.prisma.webhook.delete({ where: { id: webhookId } });
    return { id: webhookId, deleted: true };
  }
}
