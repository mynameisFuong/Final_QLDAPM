import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { Public } from '../../common/decorators/public.decorator';
import { InboxSyncService } from './inbox-sync.service';
import { FbWebhookPayload } from './inbox-webhook.types';
import { I18nContext } from 'nestjs-i18n';

/**
 * Messenger Platform webhook: Meta calls this directly (no JWT, hence
 * `@Public()`), so every request is authenticated by its own means instead —
 * the GET handshake by a shared verify token, the POST body by an HMAC
 * signature over the App Secret.
 * https://developers.facebook.com/docs/messenger-platform/webhooks
 */
@Controller('webhooks/facebook')
export class InboxWebhookController {
  constructor(
    private readonly configService: ConfigService,
    private readonly inboxSync: InboxSyncService,
  ) {}

  /** The one-time "subscribe" handshake Meta does when you save the webhook URL in the App Dashboard. */
  @Public()
  @Get()
  verify(@Query() query: Record<string, string>) {
    const verifyToken = this.configService.get<string>(
      'facebook.webhookVerifyToken',
    );
    const challenge = query['hub.challenge'];

    if (
      !verifyToken ||
      query['hub.mode'] !== 'subscribe' ||
      query['hub.verify_token'] !== verifyToken ||
      !challenge
    ) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('inbox.invalidWebhookVerification'),
      );
    }

    // Meta expects the raw challenge string back, not JSON.
    return challenge;
  }

  /** Every realtime event Meta pushes (messages, delivery/read receipts, …). */
  @Public()
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature?: string,
  ) {
    const appSecret = this.configService.get<string>('facebook.appSecret');
    if (
      !appSecret ||
      !this.hasValidSignature(request.rawBody, signature, appSecret)
    ) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('inbox.invalidWebhookSignature'),
      );
    }

    const payload = request.body as FbWebhookPayload;
    if (!payload || typeof payload !== 'object') {
      throw new BadRequestException(
        I18nContext.current()!.t('inbox.invalidWebhookPayload'),
      );
    }

    // Always ack with 200 once the signature checks out — Meta disables a
    // webhook subscription after enough non-200 responses, and processing
    // failures are already logged and swallowed per-event inside the sync
    // service rather than surfaced here.
    await this.inboxSync.handleWebhookEvent(payload);
    return { received: true };
  }

  private hasValidSignature(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    appSecret: string,
  ): boolean {
    if (!rawBody || !signature?.startsWith('sha256=')) return false;

    const expected = createHmac('sha256', appSecret)
      .update(rawBody)
      .digest('hex');
    const provided = signature.slice('sha256='.length);
    if (expected.length !== provided.length) return false;

    try {
      return timingSafeEqual(
        Buffer.from(expected, 'hex'),
        Buffer.from(provided, 'hex'),
      );
    } catch {
      return false;
    }
  }
}
