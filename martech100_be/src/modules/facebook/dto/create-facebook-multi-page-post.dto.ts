import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * This route also accepts multipart/form-data (to carry a photo/video
 * attachment), where `pageIds` arrives as a single comma-separated string
 * rather than a real array — normalize both shapes here.
 */
function toIdArray({ value }: { value: unknown }): unknown {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
  }
  return value;
}

export class CreateFacebookMultiPagePostDto {
  @Transform(toIdArray)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  pageIds: string[];

  /** Optional: a post may carry only a photo/video attachment. */
  @IsOptional()
  @IsString()
  @MaxLength(63206)
  message?: string;
}
