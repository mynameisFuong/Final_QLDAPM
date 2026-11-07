import { IsBoolean } from 'class-validator';

export class RespondInviteDto {
  /** true accepts the invite (and adds the current user as a member), false rejects it. */
  @IsBoolean()
  accept: boolean;
}
