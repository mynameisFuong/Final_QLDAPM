import { IsNotEmpty, IsString } from 'class-validator';

export class RequestJoinDto {
  @IsString()
  @IsNotEmpty()
  orgId: string;
}
