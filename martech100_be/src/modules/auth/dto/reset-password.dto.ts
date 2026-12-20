import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ResetPasswordDto {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Mã xác thực phải gồm 6 chữ số.',
  })
  otp: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword: string;
}
