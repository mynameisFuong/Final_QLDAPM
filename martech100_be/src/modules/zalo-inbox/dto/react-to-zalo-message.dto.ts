import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Reactions } from 'zca-js';

/**
 * `icon` is a zca-js `Reactions` code (e.g. `/-heart`, `/-strong`). Omitted
 * or empty removes the caller's reaction, matching `Reactions.NONE`.
 */
export class ReactToZaloMessageDto {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @IsIn(Object.values(Reactions))
  icon?: string;
}
