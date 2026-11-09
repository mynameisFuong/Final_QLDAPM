import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { CrmChannel } from '@prisma/client';

export enum MessageOrigin {
  HUMAN = 'HUMAN',
  BOT = 'BOT',
  UNKNOWN = 'UNKNOWN',
}
export class MessageOriginDto {
  @IsOptional() @IsEnum(MessageOrigin) origin?: MessageOrigin;
}
export class EmployeePerformanceQuery {
  @IsOptional() @IsIn(['day', 'week', 'month', 'custom']) period:
    'day' | 'week' | 'month' | 'custom' = 'month';
  @IsOptional() @IsIn(['Asia/Ho_Chi_Minh', 'UTC']) timezone =
    'Asia/Ho_Chi_Minh';
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsEnum(CrmChannel) channel?: CrmChannel;
  @IsOptional() @IsUUID() employeeId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 30;
}
export class ResolvePerformanceConversationDto {
  @IsUUID('4') requestId: string;
  @IsBoolean() resolved: boolean;
}
