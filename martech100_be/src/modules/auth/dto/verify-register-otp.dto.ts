import { IsString, Matches } from 'class-validator';
import { RequestRegisterOtpDto } from './request-register-otp.dto';

export class VerifyRegisterOtpDto extends RequestRegisterOtpDto {
  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Mã xác thực phải gồm 6 chữ số.',
  })
  otp: string;
}
