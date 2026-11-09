import { IsInt, IsOptional, IsString, Min, MaxLength } from 'class-validator';

/** One post's content and engagement, as fed to the AI prompt. */
export class PostSuggestionInputDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  pageName?: string;

  @IsOptional()
  @IsString()
  createdTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  reactions?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  comments?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shares?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  reach?: number;
}
