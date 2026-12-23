import { Injectable } from '@nestjs/common';
import { Prisma, UserSetting } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the user's preferences, creating the row on first access so we
   * don't need a backfill migration for existing users. The schema defaults
   * (theme=system, language=vi) define what "not configured yet" means.
   *
   * MySQL can race on the first two concurrent reads because Prisma may
   * implement upsert as separate statements. Read the winning row on P2002.
   */
  async getPreferences(userId: string): Promise<UserSetting> {
    try {
      return await this.prisma.userSetting.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const saved = await this.prisma.userSetting.findUnique({ where: { userId } });
        if (saved) return saved;
      }
      throw error;
    }
  }

  /**
   * Upsert so a first-time save works even if the user never issued a GET.
   * Undefined fields are left untouched by Prisma, so a partial body only
   * updates what the client actually sent.
   */
  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<UserSetting> {
    return this.prisma.userSetting.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
  }
}
