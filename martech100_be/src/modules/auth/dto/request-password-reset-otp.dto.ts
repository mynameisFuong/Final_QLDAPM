import { IsEmail, MaxLength } from 'class-validator';

export class RequestPasswordResetOtpDto {
  @IsEmail()
  @MaxLength(255)
  email: string;
}
