import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

export class ZaloConversationPreferencesDto {
  @IsOptional() @IsBoolean() muted?: boolean;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(31536000)
  durationSeconds?: number;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() unread?: boolean;
  @IsOptional() @IsBoolean() syncToZalo = false;
  @ValidateIf((o) => o.syncToZalo || o.requestId !== undefined)
  @IsUUID('4')
  requestId?: string;
}
