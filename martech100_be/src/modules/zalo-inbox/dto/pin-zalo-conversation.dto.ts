import { IsBoolean } from 'class-validator';

export class PinZaloConversationDto {
  @IsBoolean()
  pinned: boolean;
}
