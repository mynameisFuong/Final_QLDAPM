import { Body, Controller, Post } from '@nestjs/common';
import { AiService } from './ai.service';
import { GeneratePostSuggestionsDto } from './dto/generate-post-suggestions.dto';

/** Protected by the global JwtAuthGuard, same as every other controller. */
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  /** AI content suggestions for `channels/posts`, based on recent post performance. */
  @Post('post-suggestions')
  generatePostSuggestions(@Body() dto: GeneratePostSuggestionsDto) {
    return this.aiService.generatePostSuggestions(dto.posts);
  }
}
