import {
  IsHexColor,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateZaloTagDto {
  /**
   * A nick (ZaloPersonalConnection row id) the caller owns — only used to
   * confirm the caller actually has a Zalo nick. The tag itself belongs to
   * the caller's account, shared across every nick they have.
   */
  @IsUUID()
  accountId: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;

  /** #RRGGBB. Defaults to the schema's blue when omitted. */
  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class UpdateZaloTagDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class ListZaloTagsDto {
  /** Optional nick to confirm the caller owns; the result is always the caller's whole catalogue. */
  @IsOptional()
  @IsUUID()
  accountId?: string;
}
