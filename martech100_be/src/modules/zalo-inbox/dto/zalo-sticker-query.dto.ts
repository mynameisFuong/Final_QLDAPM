import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ZaloStickerCatalogQueryDto {
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class ZaloStickerSearchQueryDto extends ZaloStickerCatalogQueryDto {
  @IsString()
  q!: string;
}

/** Type-ahead: short keyword, few results. */
export class ZaloStickerSuggestQueryDto {
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit = 8;
}

export class ZaloStickerAccountQueryDto {
  @IsOptional()
  @IsUUID()
  accountId?: string;
}
