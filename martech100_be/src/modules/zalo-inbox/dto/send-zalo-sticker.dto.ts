import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';

export class SendZaloStickerDto {
  /** Opt-in idempotency; without it the legacy unconfirmed path is used. */
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @IsInt()
  @Min(1)
  id!: number;

  @IsInt()
  @Min(0)
  cateId!: number;

  @IsInt()
  @Min(1)
  type!: number;
}
