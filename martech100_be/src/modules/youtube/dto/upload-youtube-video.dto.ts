import { IsIn, IsString, MaxLength } from 'class-validator';

export class UploadYouTubeVideoDto {
  @IsString()
  @MaxLength(100)
  title: string;

  @IsString()
  @MaxLength(5000)
  description: string;

  @IsIn(['private', 'unlisted', 'public'])
  privacyStatus: string;

  @IsIn(['true', 'false'])
  madeForKids: string;

  @IsIn(['video', 'shorts'])
  uploadKind: string;
}
