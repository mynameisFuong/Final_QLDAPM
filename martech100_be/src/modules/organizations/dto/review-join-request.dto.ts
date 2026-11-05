import { IsBoolean } from 'class-validator';

export class ReviewJoinRequestDto {
  /** true approves the request (and adds the requester as a member), false rejects it. */
  @IsBoolean()
  approve: boolean;
}
