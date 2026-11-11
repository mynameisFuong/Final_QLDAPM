import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';

export class ListOlderMessagesDto {
  /** Only messages sent strictly before this timestamp — the oldest message currently shown, so "load more" pages backward with no gap or overlap. */
  @IsDateString()
  before!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
