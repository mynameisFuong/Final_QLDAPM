import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class ConnectFacebookTokenDto {
  /**
   * A Facebook User Access Token pasted by the user (e.g. from the Graph API
   * Explorer). It is exchanged for a long-lived token before being stored, so
   * a short-lived token is fine here.
   *
   * Trimmed first: copying from the Graph Explorer very often drags along
   * whitespace or a trailing newline, which would otherwise fail the shape
   * check for no good reason.
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(50, { message: 'Token Facebook không hợp lệ (quá ngắn).' })
  @MaxLength(1000)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message:
      'Token Facebook chỉ gồm chữ, số và các ký tự _ - (kiểm tra lại phần sao chép).',
  })
  userAccessToken: string;
}
