import { IsBoolean } from 'class-validator';

export class PinConversationDto {
  /** true pins the thread to the top of the inbox, false unpins it. */
  @IsBoolean()
  pinned: boolean;
}
