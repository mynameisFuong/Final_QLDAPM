import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * Opens the 1-1 thread with a Zalo user the nick is not necessarily friends
 * with — the uid comes from a phone-number lookup, a shared contact card or
 * a group member list.
 */
export class OpenZaloDirectConversationDto {
  /** Which linked nick the chat belongs to. */
  @IsUUID()
  accountId: string;

  /** Zalo's uid for the peer. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  userId: string;

  /** Fallback name when Zalo's own profile lookup comes back empty. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  displayName?: string;
}
