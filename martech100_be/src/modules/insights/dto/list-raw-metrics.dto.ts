import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { InsightPeriod } from '@prisma/client';
import { InsightRangeDto } from './insight-range.dto';

export class ListRawMetricsDto extends InsightRangeDto {
  /** Comma-separated Graph metric names; omitted returns every metric. */
  @IsOptional()
  @IsString()
  metric?: string;

  @IsOptional()
  @IsEnum(InsightPeriod)
  period?: InsightPeriod;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;
}
