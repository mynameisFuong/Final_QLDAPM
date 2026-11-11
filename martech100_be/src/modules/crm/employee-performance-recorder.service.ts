import { Injectable, Logger } from '@nestjs/common';
import { CrmChannel } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService, CrmScope } from './crm-access.service';
import { MessageOrigin } from './dto/employee-performance.dto';

export const performanceKey = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export interface PerformanceContext {
  scope: CrmScope;
  origin: MessageOrigin;
}

@Injectable()
export class EmployeePerformanceRecorder {
  private readonly logger = new Logger(EmployeePerformanceRecorder.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  async prepare(
    userId: string,
    origin?: MessageOrigin,
  ): Promise<PerformanceContext> {
    return {
      scope: await this.access.scope(userId),
      origin: origin ?? MessageOrigin.UNKNOWN,
    };
  }

  /** Called only after existing send returns a provider ID. Recording failure must
   * never turn a successful provider send into a retryable send failure. */
  async confirmed(
    context: PerformanceContext,
    channel: CrmChannel,
    account: string,
    providerMessageId?: string | null,
  ) {
    if (!providerMessageId || providerMessageId.startsWith('local-')) return;
    try {
      const message =
        channel === 'FACEBOOK'
          ? await this.prisma.message.findFirst({
              where: {
                fbMessageId: providerMessageId,
                isFromPage: true,
                conversation: { page: { pageId: account } },
              },
              select: {
                sentAt: true,
                conversationId: true,
                conversation: { select: { pageId: true } },
              },
            })
          : await this.prisma.zaloMessage.findFirst({
              where: {
                zaloMessageId: providerMessageId,
                isFromSelf: true,
                conversation: { accountId: account, threadType: 'USER' },
              },
              select: {
                sentAt: true,
                conversationId: true,
                conversation: { select: { accountId: true } },
              },
            });
      if (!message) return;
      const accountId =
        'pageId' in message.conversation
          ? message.conversation.pageId
          : message.conversation.accountId;
      this.access.assertSource(context.scope, channel, accountId);
      await this.prisma.employeePerformanceEvent.createMany({
        skipDuplicates: true,
        data: [
          {
            eventKey: performanceKey(
              'MESSAGE_SENT',
              channel,
              accountId,
              providerMessageId,
            ),
            scopeKey: context.scope.scopeKey,
            actorId: context.scope.userId,
            channel,
            accountId,
            conversationId: message.conversationId,
            kind: 'MESSAGE_SENT',
            origin: context.origin,
            providerMessageId,
            occurredAt: message.sentAt,
          },
        ],
      });
    } catch {
      this.logger.warn('EMPLOYEE_SEND_ATTRIBUTION_NOT_RECORDED');
    }
  }
}
