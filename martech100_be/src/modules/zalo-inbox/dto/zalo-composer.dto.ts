import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { TextStyle } from 'zca-js';

export class ZaloComposerRequestDto {
  @IsUUID('4')
  requestId!: string;
}

export class SendZaloContactCardDto extends ZaloComposerRequestDto {
  @IsString()
  @Matches(/^\d{1,64}$/)
  contactUserId!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+?\d{6,20}$/)
  phoneNumber?: string;
}

export class ZaloTextStyleDto {
  @IsInt()
  @Min(0)
  start!: number;

  @IsInt()
  @Min(1)
  len!: number;

  @IsEnum(TextStyle)
  st!: TextStyle;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(8)
  indentSize?: number;
}

export class SendZaloRichTextDto extends ZaloComposerRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message!: string;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ZaloTextStyleDto)
  styles!: ZaloTextStyleDto[];
}

export class SendZaloPresetDto extends ZaloComposerRequestDto {
  @IsString()
  @IsEnum({ TEMPLATE: 'template', BANK: 'bank' })
  kind!: 'template' | 'bank';

  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{1,64}$/)
  presetId!: string;
}
