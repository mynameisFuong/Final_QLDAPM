import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class ListOlderZaloMessagesDto {
  /** Only messages sent strictly before this timestamp — the oldest one currently shown. */
  @IsDateString()
  before!: string;

  /** Tie-breaker returned as nextCursor.beforeId; preserves equal-time rows. */
  @IsOptional()
  @IsUUID()
  beforeId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
