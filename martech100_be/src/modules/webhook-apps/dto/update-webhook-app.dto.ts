import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpdateWebhookAppDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;
}
