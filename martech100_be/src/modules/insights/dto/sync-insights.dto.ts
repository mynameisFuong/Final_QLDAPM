import { InsightSyncScope } from '@prisma/client';
import { IsArray, IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { InsightRangeDto } from './insight-range.dto';

export class SyncInsightsDto extends InsightRangeDto {
  /**
   * Which slices to pull. Defaults to everything the configuration enables
   * (Ads only when FB_INSIGHTS_ADS_ENABLED=true).
   */
  @IsOptional()
  @IsArray()
  @IsEnum(InsightSyncScope, { each: true })
  scopes?: InsightSyncScope[];

  /**
   * Re-read this Page's access token from Facebook and store it before
   * syncing. Use it when the Page's own token is the suspected problem —
   * a stale token makes every metric read fail, so refreshing it first is
   * what turns a failing sync into a working one.
   */
  @IsOptional()
  @IsBoolean()
  refreshToken?: boolean;
}
