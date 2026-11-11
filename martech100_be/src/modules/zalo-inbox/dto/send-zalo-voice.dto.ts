import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ZALO_VOICE_MAX_MS } from '../zalo-upload-validation';

export class SendZaloVoiceDto {
  @IsUUID('4')
  requestId!: string;

  /** The recorder's own clock; used only when the file carries no duration. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(ZALO_VOICE_MAX_MS)
  durationMs?: number;
}
