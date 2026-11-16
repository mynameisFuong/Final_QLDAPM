import { HttpService } from '@nestjs/axios';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { of, throwError } from 'rxjs';
import { AiService } from './ai.service';

describe('AiService', () => {
  const http = { post: jest.fn() };
  const config = { get: jest.fn() };
  const service = new AiService(
    http as unknown as HttpService,
    config as unknown as ConfigService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockImplementation((key: string) =>
      key === 'openai.apiKey' ? 'sk-test' : 'gpt-4o-mini',
    );
  });

  it('refuses to call OpenAI with no posts', async () => {
    await expect(service.generatePostSuggestions([])).rejects.toThrow(
      BadRequestException,
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  it('refuses to call OpenAI when the API key is not configured', async () => {
    config.get.mockReturnValue(undefined);
    await expect(
      service.generatePostSuggestions([{ message: 'xin chào' }]),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('sends the API key and posts, and parses a bare JSON array reply', async () => {
    http.post.mockReturnValue(
      of({
        data: {
          choices: [
            { message: { content: '["Đăng video nhiều hơn", "Thử giờ tối"]' } },
          ],
        },
      }),
    );

    const result = await service.generatePostSuggestions([
      { message: 'Khai trương cửa hàng mới', reactions: 10, comments: 2 },
    ]);

    expect(result).toEqual({
      suggestions: ['Đăng video nhiều hơn', 'Thử giờ tối'],
    });
    expect(http.post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/chat/completions',
      expect.objectContaining({ model: 'gpt-4o-mini' }),
      expect.objectContaining({
        headers: { Authorization: 'Bearer sk-test' },
      }),
    );
  });

  it('parses a JSON array wrapped in a markdown code fence', async () => {
    http.post.mockReturnValue(
      of({
        data: {
          choices: [
            {
              message: {
                content: '```json\n["Gợi ý A", "Gợi ý B"]\n```',
              },
            },
          ],
        },
      }),
    );

    const result = await service.generatePostSuggestions([{ message: 'a' }]);

    expect(result.suggestions).toEqual(['Gợi ý A', 'Gợi ý B']);
  });

  it('falls back to splitting lines when the reply is not JSON at all', async () => {
    http.post.mockReturnValue(
      of({
        data: {
          choices: [{ message: { content: '- Gợi ý một\n- Gợi ý hai\n' } }],
        },
      }),
    );

    const result = await service.generatePostSuggestions([{ message: 'a' }]);

    expect(result.suggestions).toEqual(['Gợi ý một', 'Gợi ý hai']);
  });

  it('turns an OpenAI failure into a clear service-unavailable error', async () => {
    http.post.mockReturnValue(throwError(() => new Error('timeout')));

    await expect(
      service.generatePostSuggestions([{ message: 'a' }]),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
