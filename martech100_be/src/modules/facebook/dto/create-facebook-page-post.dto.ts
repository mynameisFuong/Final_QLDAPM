import { IsOptional, IsString, MaxLength } from 'class-validator';

/** `message` is optional here: a post may carry only a photo/video attachment. */
export class CreateFacebookPagePostDto {
  @IsOptional()
  @IsString()
  @MaxLength(63206)
  message?: string;
}
