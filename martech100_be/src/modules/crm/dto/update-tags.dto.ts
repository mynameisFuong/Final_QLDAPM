import { ArrayMaxSize, ArrayUnique, IsArray, IsString } from 'class-validator';

export class UpdateTagsDto {
  /** Tag ids the customer should end up with — the full set, not a delta. */
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  tags: string[];
}
