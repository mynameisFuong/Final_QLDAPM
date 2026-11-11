import { ArrayUnique, IsArray, IsString } from 'class-validator';

export class UpdateZaloConversationTagsDto {
  /** Tag ids the conversation should end up with — the full set, not a delta. */
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  tags: string[];
}
