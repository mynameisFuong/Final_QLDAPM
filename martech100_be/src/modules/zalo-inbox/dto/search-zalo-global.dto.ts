import { Type } from 'class-transformer';
import {
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const ZALO_GLOBAL_RESULT_TYPES = [
  'FRIEND',
  'GROUP',
  'MESSAGE',
  'IMAGE',
  'VIDEO',
  'FILE',
] as const;

export type ZaloGlobalResultType = (typeof ZALO_GLOBAL_RESULT_TYPES)[number];

export class SearchZaloGlobalDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q!: string;

  @IsOptional()
  @IsUUID('4')
  accountId?: string;

  /** Comma-separated: FRIEND,GROUP,MESSAGE,IMAGE,VIDEO,FILE. */
  @IsOptional()
  @IsString()
  @Matches(
    /^(FRIEND|GROUP|MESSAGE|IMAGE|VIDEO|FILE)(,(FRIEND|GROUP|MESSAGE|IMAGE|VIDEO|FILE))*$/,
  )
  types?: string;

  /** Narrow message/media results to one conversation the caller owns. */
  @IsOptional()
  @IsUUID('4')
  conversationId?: string;

  /** Zalo uid of the sender; only meaningful for MESSAGE/IMAGE/VIDEO/FILE. */
  @IsOptional()
  @IsString()
  @MaxLength(191)
  senderId?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
