import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

function toStringArray(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = Array.isArray(value) ? value : [value];
  const parsed = raw
    .flatMap((entry) => String(entry).split(','))
    .map((entry) => entry.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : undefined;
}

export class ListUnifiedConversationsDto {
  /** When true, only conversations whose last message is from the other side. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  onlyUnanswered?: boolean;

  /** When true, only conversations with unread messages or manual unread mark. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unreadOnly?: boolean;

  /** Narrows the merged list to one source; omitted returns both. */
  @IsOptional()
  @IsIn(['FACEBOOK', 'ZALO'])
  source?: 'FACEBOOK' | 'ZALO';

  /** Narrows the merged list to a single Facebook Page ID or Zalo Account ID. */
  @IsOptional()
  @IsString()
  @MaxLength(191)
  accountId?: string;

  /** Free-text search against contact name, account label, last message, and tags. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  /** Filter conversations having at least one of these tag IDs. */
  @IsOptional()
  @Transform(({ value }) => toStringArray(value))
  @IsArray()
  @IsString({ each: true })
  tagIds?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  /**
   * Opt-in legacy behavior: embed the initial page of messages per thread.
   * Defaults to false so the unified list stays slim and loads messages lazily.
   */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeMessages?: boolean;
}
