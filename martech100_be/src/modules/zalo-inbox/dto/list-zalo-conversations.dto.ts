import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class ListZaloConversationsDto {
  /** Searches thread, message, tag, and linked nick names before pagination. */
  @IsOptional()
  @IsString()
  q?: string;

  /** Narrows to one linked nick; omitted means every nick the user owns. */
  @IsOptional()
  @IsUUID()
  accountId?: string;

  /** When true, only threads whose last message came from the other side. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  onlyUnanswered?: boolean;

  /**
   * When true, only threads with unread messages. Used for the inbox's
   * "Chưa đọc" tab, which fetches its own (typically short) complete list
   * instead of paging through the main "Tất cả" feed.
   */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unreadOnly?: boolean;

  /** Narrows to threads tagged with at least one of these tag ids. */
  @IsOptional()
  @Transform(({ value }) => (Array.isArray(value) ? value : [value]))
  @IsArray()
  @IsString({ each: true })
  tagIds?: string[];

  /** Inclusive lower bound on `lastMessageAt`. */
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  /** Inclusive upper bound on `lastMessageAt`. */
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  /** How many conversations to skip — the count already loaded on the client. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
