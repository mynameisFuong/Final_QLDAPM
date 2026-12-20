import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FacebookSendAttemptService {
  constructor(private readonly prisma: PrismaService) {}

  async status(userId: string, requestId: string) {
    const attempt = await this.prisma.facebookSendAttempt.findUnique({
      where: { userId_requestId: { userId, requestId } },
    });
    if (!attempt) throw new NotFoundException();
    return attempt;
  }

  async execute<T extends object>(
    userId: string,
    requestId: string,
    payload: {
      pageId: string;
      recipientId: string;
      text: string;
      origin?: string;
      orgId?: string;
    },
    send: (confirm: (result: T) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          payload.pageId,
          payload.recipientId,
          payload.text,
          payload.origin ?? null,
          payload.orgId ?? null,
        ]),
      )
      .digest('hex');
    const where = { userId_requestId: { userId, requestId } };
    try {
      await this.prisma.facebookSendAttempt.create({
        data: {
          userId,
          requestId,
          pageId: payload.pageId,
          orgId: payload.orgId,
          fingerprint,
          status: 'PENDING',
        },
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      )
        throw error;
      const previous = await this.status(userId, requestId);
      if (previous.fingerprint !== fingerprint)
        throw new ConflictException({ error: 'IDEMPOTENCY_PAYLOAD_MISMATCH' });
      if (previous.status === 'SENT' && previous.result !== null)
        return previous.result as T;
      throw new ConflictException({ error: 'FACEBOOK_SEND_UNCERTAIN' });
    }

    let confirmed = false;
    const confirm = async (result: T) => {
      await this.prisma.facebookSendAttempt.update({
        where,
        data: { status: 'SENT', result: result as Prisma.InputJsonValue },
      });
      confirmed = true;
    };
    try {
      return await send(confirm);
    } catch (error) {
      // A provider response may be lost. Never retry the provider call for this key.
      if (!confirmed) {
        await this.prisma.facebookSendAttempt
          .updateMany({
            where: { userId, requestId, status: 'PENDING' },
            data: { status: 'UNCERTAIN' },
          })
          .catch(() => {});
      }
      throw new ConflictException({
        error: confirmed
          ? 'FACEBOOK_SEND_LOCAL_SYNC_PENDING'
          : 'FACEBOOK_SEND_UNCERTAIN',
      });
    }
  }
}
