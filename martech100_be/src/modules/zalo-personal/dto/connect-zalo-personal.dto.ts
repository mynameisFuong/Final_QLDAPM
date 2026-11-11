import { IsOptional, IsUUID } from 'class-validator';

/** An existing owned account may request QR reauthentication explicitly. */
export class ConnectZaloPersonalDto {
  @IsOptional()
  @IsUUID('4')
  accountId?: string;
}
