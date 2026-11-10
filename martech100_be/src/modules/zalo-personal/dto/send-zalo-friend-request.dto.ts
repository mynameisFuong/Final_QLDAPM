import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SendZaloFriendRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  message: string;
}
