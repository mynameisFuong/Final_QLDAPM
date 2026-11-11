import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';

export class ListUnifiedConversationsDto {
  /** When true, only conversations whose last message is from the other side. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  onlyUnanswered?: boolean;

  /** Narrows the merged list to one source; omitted returns both. */
  @IsOptional()
  @IsIn(['FACEBOOK', 'ZALO'])
  source?: 'FACEBOOK' | 'ZALO';
}
