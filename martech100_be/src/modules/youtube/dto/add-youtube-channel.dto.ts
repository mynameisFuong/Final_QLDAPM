import { IsString, Matches } from 'class-validator';

export class AddYouTubeChannelDto {
  @IsString()
  @Matches(/^UC[A-Za-z0-9_-]{22}$/, {
    message: 'Nhập YouTube channel ID hợp lệ (bắt đầu bằng UC).',
  })
  channelId: string;
}
