import { Equals, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';

export class ValidateZaloFilesDto {
  @IsUUID('4')
  conversationId!: string;
}

export class SendZaloFilesDto extends ValidateZaloFilesDto {
  @IsUUID('4')
  requestId!: string;

  @Equals(true)
  @Transform(({ value }) => (value === 'true' ? true : value))
  confirm!: true;
}
