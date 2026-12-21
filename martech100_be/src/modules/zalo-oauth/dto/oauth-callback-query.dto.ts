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

  // Zalo may echo this value. Token exchange uses the server-stored verifier.
  @IsOptional()
  @IsString()
  code_challenge?: string;

  @IsOptional()
  @IsString()
  error?: string;
}
