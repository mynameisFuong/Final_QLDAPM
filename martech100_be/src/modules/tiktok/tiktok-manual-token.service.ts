import { Injectable } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { PrismaService } from '../../prisma/prisma.service';

const CREDENTIAL_ID = 'public-crawler';

@Injectable()
export class TikTokManualTokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: TokenEncryptionService,
  ) {}

  async token(): Promise<string | null> {
    const row = await this.prisma.tikTokCrawlerCredential.findUnique({
      where: { id: CREDENTIAL_ID },
    });
    if (!row || row.lastFailedAt) return null;
    return this.encryption.decrypt(row.tokenEncrypted).trim() || null;
  }

  async status() {
    const row = await this.prisma.tikTokCrawlerCredential.findUnique({
      where: { id: CREDENTIAL_ID },
      select: {
        tokenSuffix: true,
        updatedAt: true,
        lastFailedAt: true,
      },
    });
    return {
      configured: Boolean(row),
      usable: Boolean(row && !row.lastFailedAt),
      suffix: row?.tokenSuffix ?? null,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      lastFailedAt: row?.lastFailedAt?.toISOString() ?? null,
    };
  }

  async save(value: string, userId: string) {
    const token = value.trim();
    await this.prisma.tikTokCrawlerCredential.upsert({
      where: { id: CREDENTIAL_ID },
      create: {
        id: CREDENTIAL_ID,
        tokenEncrypted: this.encryption.encrypt(token),
        tokenSuffix: token.slice(-6),
        updatedById: userId,
      },
      update: {
        tokenEncrypted: this.encryption.encrypt(token),
        tokenSuffix: token.slice(-6),
        updatedById: userId,
        lastFailedAt: null,
      },
    });
  }

  async remove() {
    await this.prisma.tikTokCrawlerCredential.deleteMany({
      where: { id: CREDENTIAL_ID },
    });
  }

  async markFailed() {
    await this.prisma.tikTokCrawlerCredential.updateMany({
      where: { id: CREDENTIAL_ID },
      data: { lastFailedAt: new Date() },
    });
  }
}
