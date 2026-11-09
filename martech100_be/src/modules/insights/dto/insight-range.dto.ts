import { IsDateString, IsOptional } from 'class-validator';

/**
 * Shared date window. Both ends are inclusive and default to the trailing
 * 28 days (see InsightsQueryService.resolveRange).
 */
export class InsightRangeDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
