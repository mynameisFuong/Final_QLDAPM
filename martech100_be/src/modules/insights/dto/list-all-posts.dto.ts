import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { InsightRangeDto } from './insight-range.dto';

/** Posts across every connected page — the `channels/posts` directory. */
export class ListAllPostsDto extends InsightRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  pageSize?: number;

  /**
   * Any column of `page_post_insights` (e.g. `reach`, `impressions`,
   * `comments`, `reactions`, `shares`, `engagements`, `publishedAt`).
   * Validated against the Prisma schema at request time.
   */
  @IsOptional()
  @IsString()
  sortBy?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}
