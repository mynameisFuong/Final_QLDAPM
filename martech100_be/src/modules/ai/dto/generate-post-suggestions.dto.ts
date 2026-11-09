import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { PostSuggestionInputDto } from './post-suggestion-input.dto';

export class GeneratePostSuggestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PostSuggestionInputDto)
  posts: PostSuggestionInputDto[];
}
