import {
  IsHexColor,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateTagDto {
  /** Our internal FacebookPage row id the tag belongs to. */
  @IsString()
  pageId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;

  /** #RRGGBB. Defaults to the schema's blue when omitted. */
  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class UpdateTagDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class ListTagsDto {
  @IsOptional()
  @IsString()
  pageId?: string;
}
