import { IsNotEmpty, IsString } from 'class-validator';

export class ConnectTokenDto {
  @IsString()
  @IsNotEmpty()
  userAccessToken: string;
}
