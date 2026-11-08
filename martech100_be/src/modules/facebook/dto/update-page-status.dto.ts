import { IsBoolean } from 'class-validator';

export class UpdatePageStatusDto {
  @IsBoolean()
  isActive: boolean;
}
