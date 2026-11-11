import { Type } from 'class-transformer';
import { PickType } from '@nestjs/mapped-types';
import {
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MaxLength,
  IsNotEmpty,
} from 'class-validator';

export class ListZaloSharedDto {
  @IsOptional()
  @IsIn(['images', 'videos', 'files', 'links'])
  type?: 'images' | 'videos' | 'files' | 'links';

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;
}

export class SearchZaloMessagesDto extends PickType(ListZaloSharedDto, [
  'cursor',
  'limit',
  'from',
  'to',
] as const) {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  q!: string;

  @IsOptional()
  @IsString()
  @MaxLength(191)
  senderId?: string;
}

export class ZaloMessageContextDto extends PickType(ListZaloSharedDto, [
  'limit',
] as const) {
  @Max(50)
  limit = 20;
}
