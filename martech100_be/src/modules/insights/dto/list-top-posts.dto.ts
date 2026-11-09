import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { InsightRangeDto } from './insight-range.dto';

export class ListTopPostsDto extends InsightRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  /**
   * Any column of `page_post_insights`. Validated against the Prisma schema
   * at request time rather than enumerated here, so a new KPI column becomes
   * sortable without touching this DTO.
   */
  @IsOptional()
  @IsString()
  sortBy?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}
