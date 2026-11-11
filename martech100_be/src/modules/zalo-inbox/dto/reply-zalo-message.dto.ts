import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class ReplyZaloMessageDto {
  @IsUUID('4')
  requestId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;
}
