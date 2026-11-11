import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Style, TextStyle } from 'zca-js';
import { isUUID } from 'class-validator';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
} from '../zalo-personal/zalo-personal.connector';
import {
  confirmedZaloMessageId,
  ZaloConfirmedSendPersistenceError,
} from '../zalo-personal/zalo-send-confirmation';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import {
  SendZaloContactCardDto,
  SendZaloPresetDto,
  SendZaloRichTextDto,
} from './dto/zalo-composer.dto';

type Preset = {
  ownerId: string;
  id: string;
  kind: 'template' | 'bank';
  label: string;
  text: string;
};

/** Uses existing owner isolation and durable action reservations. No new store,
 * provider runtime, background worker or schema is needed for these senders. */
@Injectable()
export class ZaloComposerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly actions: ZaloInboxActionsService,
    private readonly sync: ZaloInboxSyncService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
  ) {}

  async sendCard(
    ownerId: string,
    conversationId: string,
    dto: SendZaloContactCardDto,
  ) {
    const destination = await this.destination(ownerId, conversationId);
    if (!this.connector.sendContactCard)
      throw new UnprocessableEntityException({
        error: 'PROVIDER_UNSUPPORTED',
        message: 'Connector không hỗ trợ danh thiếp.',
      });
    return this.actions.execute(
      ownerId,
      dto.requestId,
      [
        'contact-card',
        conversationId,
        dto.contactUserId,
        dto.phoneNumber ?? null,
      ],
      () => this.connected(destination),
      async () => {
        const result = await this.connector.sendContactCard!({
          connectionId: destination.account.connectionId!,
          threadId: destination.threadId,
          threadType: destination.threadType,
          contactUserId: dto.contactUserId,
          ...(dto.phoneNumber ? { phoneNumber: dto.phoneNumber } : {}),
        });
        const messageId = confirmedZaloMessageId(result.messageId);
        if (!messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận danh thiếp. Không tự gửi lại.',
          );
        return {
          sent: true,
          messageId,
          conversationId,
          syncStatus: 'LISTENER_PENDING',
        };
      },
    );
  }

  async sendRichText(
    ownerId: string,
    conversationId: string,
    dto: SendZaloRichTextDto,
  ) {
    const styles = validateStyles(dto.message, dto.styles);
    return this.sendText(
      ownerId,
      conversationId,
      dto.requestId,
      dto.message,
      styles,
    );
  }

  listPresets(ownerId: string) {
    return {
      items: this.presets()
        .filter((preset) => preset.ownerId === ownerId)
        .map((preset) => ({
          id: preset.id,
          kind: preset.kind,
          label: preset.label,
          text: preset.text,
        })),
    };
  }

  async sendPreset(
    ownerId: string,
    conversationId: string,
    dto: SendZaloPresetDto,
  ) {
    const preset = this.presets().find(
      (item) =>
        item.ownerId === ownerId &&
        item.id === dto.presetId &&
        item.kind === dto.kind,
    );
    if (!preset)
      throw new NotFoundException(
        'Không tìm thấy mẫu đã cấu hình cho tài khoản này.',
      );
    return this.sendText(
      ownerId,
      conversationId,
      dto.requestId,
      preset.text,
      [],
      [dto.kind, dto.presetId],
    );
  }

  private async sendText(
    ownerId: string,
    conversationId: string,
    requestId: string,
    text: string,
    styles: Style[],
    source: string[] = [],
  ) {
    const destination = await this.destination(ownerId, conversationId);
    return this.actions.execute(
      ownerId,
      requestId,
      ['composer-text', conversationId, text, styles, source],
      () => this.connected(destination),
      async () => {
        let result: { messageId: string | null };
        let errorCode: string | null = null;
        try {
          result = await this.sync.sendMessage(
            ownerId,
            destination.accountId,
            destination.threadId,
            text,
            undefined,
            undefined,
            undefined,
            styles,
          );
        } catch (error) {
          if (!(error instanceof ZaloConfirmedSendPersistenceError))
            throw error;
          result = { messageId: error.providerMessageId };
          errorCode = 'LOCAL_PERSISTENCE_FAILED';
        }
        const messageId = confirmedZaloMessageId(result.messageId);
        if (!messageId)
          throw new ServiceUnavailableException(
            'Zalo chưa xác nhận tin nhắn. Không tự gửi lại.',
          );
        return { sent: true, messageId, conversationId, styles, errorCode };
      },
    );
  }

  private async destination(ownerId: string, conversationId: string) {
    const result = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      select: {
        accountId: true,
        threadId: true,
        threadType: true,
        account: { select: { status: true, connectionId: true } },
      },
    });
    if (!result) throw new NotFoundException('Không tìm thấy hội thoại Zalo.');
    return result;
  }

  private connected(destination: {
    account: { status: string; connectionId: string | null };
  }) {
    if (
      !isZaloStatusUsable(destination.account.status) ||
      !destination.account.connectionId
    )
      throw new ServiceUnavailableException('Tài khoản Zalo đang offline.');
  }

  /** Existing CRM has no persisted template/bank model. Opt-in server config
   * exposes only owner-scoped presets until a separately reviewed schema exists. */
  private presets(): Preset[] {
    try {
      const parsed: unknown = JSON.parse(
        process.env.ZALO_COMPOSER_PRESETS_JSON || '[]',
      );
      if (!Array.isArray(parsed) || parsed.length > 500) throw new Error();
      const seen = new Set<string>();
      return parsed.map((value: unknown) => {
        if (!value || typeof value !== 'object' || Array.isArray(value))
          throw new Error();
        const row = value as Record<string, unknown>;
        if (
          typeof row.ownerId !== 'string' ||
          !isUUID(row.ownerId) ||
          typeof row.id !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(row.id) ||
          typeof row.kind !== 'string' ||
          !['template', 'bank'].includes(row.kind) ||
          typeof row.label !== 'string' ||
          !row.label.trim() ||
          row.label.length > 100 ||
          typeof row.text !== 'string' ||
          !row.text.trim() ||
          row.text.length > 4000
        )
          throw new Error();
        const key = `${row.ownerId}:${row.kind}:${row.id}`;
        if (seen.has(key)) throw new Error();
        seen.add(key);
        return {
          ownerId: row.ownerId,
          id: row.id,
          kind: row.kind as Preset['kind'],
          label: row.label,
          text: row.text,
        };
      });
    } catch {
      throw new ServiceUnavailableException({
        error: 'PRESETS_CONFIG_INVALID',
        message: 'Cấu hình mẫu nhắn tin không hợp lệ.',
      });
    }
  }
}

export function validateStyles(
  text: string,
  input: SendZaloRichTextDto['styles'],
): Style[] {
  if (!text.trim()) throw new BadRequestException('Tin nhắn không được trống.');
  const splitsPair = (offset: number) =>
    offset > 0 &&
    offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]) &&
    /[\uDC00-\uDFFF]/.test(text[offset]);
  return input.map((style) => {
    if (
      style.start + style.len > text.length ||
      splitsPair(style.start) ||
      splitsPair(style.start + style.len) ||
      (style.indentSize !== undefined && style.st !== TextStyle.Indent)
    )
      throw new BadRequestException('Vùng định dạng UTF-16 không hợp lệ.');
    return style.st === TextStyle.Indent
      ? {
          start: style.start,
          len: style.len,
          st: style.st,
          ...(style.indentSize ? { indentSize: style.indentSize } : {}),
        }
      : { start: style.start, len: style.len, st: style.st };
  });
}
