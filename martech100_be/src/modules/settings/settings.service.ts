import { Injectable } from '@nestjs/common';
import { UserSetting } from '@prisma/client';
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
   * Upsert, not find-then-create: the settings page issues this concurrently
   * on first load, and two reads that both miss would both INSERT and the
   * loser would blow up on the user_id unique constraint.
   */
  getPreferences(userId: string): Promise<UserSetting> {
    return this.prisma.userSetting.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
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
