import { HttpService } from '@nestjs/axios';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { PostSuggestionInputDto } from './dto/post-suggestion-input.dto';
import { I18nContext } from 'nestjs-i18n';

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';

const SYSTEM_PROMPT =
  'Bạn là chuyên gia content marketing cho fanpage Facebook tại Việt Nam. ' +
  'Dựa trên nội dung và chỉ số tương tác của các bài viết gần đây được cung ' +
  'cấp, hãy đưa ra 5 đến 7 gợi ý NGẮN GỌN, CỤ THỂ, có thể hành động ngay, ' +
  'bằng tiếng Việt, để cải thiện nội dung và thời điểm đăng bài sắp tới. ' +
  'Chỉ trả lời bằng một mảng JSON các chuỗi, ví dụ: ["gợi ý 1", "gợi ý 2"]. ' +
  'Không thêm bất kỳ văn bản nào khác ngoài mảng JSON đó.';

type OpenAiChatResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Turns a handful of recent posts (content + engagement) into a short list
   * of Vietnamese content suggestions via OpenAI's chat completions API.
   */
  async generatePostSuggestions(
    posts: PostSuggestionInputDto[],
  ): Promise<{ suggestions: string[] }> {
    if (posts.length === 0) {
      throw new BadRequestException(
        I18nContext.current()!.t('ai.needAtLeastOnePost'),
      );
    }

    const apiKey = this.configService.get<string>('openai.apiKey');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Chưa cấu hình OPENAI_API_KEY trên server.',
      );
    }
    const model =
      this.configService.get<string>('openai.model') || 'gpt-4o-mini';

    try {
      const response = await firstValueFrom(
        this.httpService.post<OpenAiChatResponse>(
          OPENAI_CHAT_URL,
          {
            model,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: buildPrompt(posts) },
            ],
            temperature: 0.7,
          },
          {
            headers: { Authorization: `Bearer ${apiKey}` },
            timeout: 30_000,
          },
        ),
      );
      const content = response.data.choices?.[0]?.message?.content ?? '';
      const suggestions = parseSuggestions(content);
      if (suggestions.length === 0) {
        throw new Error('AI trả về nội dung rỗng');
      }
      return { suggestions };
    } catch (error) {
      const axiosError = error as AxiosError<{ error?: { message?: string } }>;
      this.logger.error(
        `OpenAI post-suggestion request failed: ${
          axiosError.response?.data?.error?.message ??
          (error instanceof Error ? error.message : 'unknown error')
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new ServiceUnavailableException(
        'Không gọi được AI, vui lòng thử lại sau.',
      );
    }
  }
}

function buildPrompt(posts: PostSuggestionInputDto[]): string {
  const lines = posts.map((post, index) => {
    const parts = [
      `Bài ${index + 1}`,
      post.pageName ? `Fanpage: ${post.pageName}` : null,
      post.createdTime ? `Ngày đăng: ${post.createdTime}` : null,
      `Nội dung: ${post.message?.trim() || '(không có nội dung văn bản)'}`,
      `Cảm xúc: ${post.reactions ?? 0}, Bình luận: ${post.comments ?? 0}, Chia sẻ: ${post.shares ?? 0}, Reach: ${post.reach ?? 0}`,
    ].filter(Boolean);
    return parts.join(' | ');
  });
  return `Dữ liệu các bài viết gần đây:\n${lines.join('\n')}`;
}

/**
 * The model is asked for a bare JSON array, but still sometimes wraps it in
 * a markdown code fence or adds a stray sentence — so this tries a strict
 * parse first, then falls back to pulling the first `[...]` block, and
 * finally to treating each non-empty line as one suggestion.
 */
function parseSuggestions(content: string): string[] {
  const trimmed = content.trim();

  const attempts = [trimmed, extractJsonArray(trimmed)].filter(
    (value): value is string => Boolean(value),
  );
  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean);
      }
    } catch {
      // fall through to the next attempt / the line-based fallback below
    }
  }

  return trimmed
    .split('\n')
    .map((line) => line.replace(/^[\s\-*\d.)]+/, '').trim())
    .filter(Boolean);
}

function extractJsonArray(content: string): string | null {
  const match = content.match(/\[[\s\S]*\]/);
  return match ? match[0] : null;
}
