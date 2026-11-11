import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class MuteZaloConversationDto {
  @IsBoolean()
  muted!: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(31_536_000)
  durationSeconds?: number;
}

export class UnreadZaloConversationDto {
  @IsBoolean()
  unread!: boolean;
}

export class AliasZaloConversationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  alias?: string | null;
}
