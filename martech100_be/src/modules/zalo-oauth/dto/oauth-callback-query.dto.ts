import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ZaloOAuthCallbackQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  code?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  state?: string;

  @IsOptional()
  @IsString()
  error?: string;
}
