import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ZaloCollaborationLookupDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  lookupPage?: number;
}

export class ZaloCollaborationRequestDto extends ZaloCollaborationLookupDto {
  @IsUUID('4')
  requestId!: string;
}

export class ZaloCollaborationPageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}

export class CreateZaloPollDto extends ZaloCollaborationRequestDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  question!: string;

  @Transform(({ value }) =>
    Array.isArray(value) ? value.map((item) => trim({ value: item })) : value,
  )
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(200, { each: true })
  options!: string[];

  @IsOptional()
  @IsBoolean()
  allowMultiChoices?: boolean;

  @IsOptional()
  @IsBoolean()
  allowAddNewOption?: boolean;

  @IsOptional()
  @IsBoolean()
  hideVotePreview?: boolean;

  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  expiresAt?: string;
}

export class AddZaloPollOptionsDto extends ZaloCollaborationRequestDto {
  @Transform(({ value }) =>
    Array.isArray(value) ? value.map((item) => trim({ value: item })) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(200, { each: true })
  options!: string[];
}

export class VoteZaloPollDto extends ZaloCollaborationRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(Number.MAX_SAFE_INTEGER, { each: true })
  optionIds!: number[];
}

/** Offset is mandatory: a timezone-less string is never interpreted by Windows TZ. */
export class SaveZaloReminderDto extends ZaloCollaborationRequestDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  title!: string;

  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  emoji?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  repeat = 0;
}
