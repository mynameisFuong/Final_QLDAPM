import { ThemePreference } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

// Kept deliberately small: every field is optional so the client can PATCH-style
// send only what changed, but unknown fields are rejected by the global
// ValidationPipe (forbidNonWhitelisted).
export class UpdatePreferencesDto {
  @IsOptional()
  @IsEnum(ThemePreference, {
    message: 'theme must be one of: light, dark, system',
  })
  theme?: ThemePreference;

  @IsOptional()
  @IsIn(['vi', 'en'], { message: 'language must be one of: vi, en' })
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  notifyTokenExpiry?: boolean;
}
