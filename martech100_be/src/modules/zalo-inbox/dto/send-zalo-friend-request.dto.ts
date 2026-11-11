import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class SendZaloFriendRequestDto {
  /** Which linked nick sends the request. */
  @IsUUID()
  accountId: string;

  /** Falls back to a default greeting when left blank. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  message?: string;
}
