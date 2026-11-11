import { PageAccessRequestStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

export class ListPageAccessRequestsDto {
  @IsOptional()
  @IsEnum(PageAccessRequestStatus)
  status?: PageAccessRequestStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export class ApprovePageAccessRequestDto {
  @IsOptional()
  @IsBoolean()
  canView?: boolean;

  @IsOptional()
  @IsBoolean()
  canCreatePost?: boolean;

  @IsOptional()
  @IsBoolean()
  canReplyComment?: boolean;

  @IsOptional()
  @IsBoolean()
  canReplyMessage?: boolean;

  @IsOptional()
  @IsBoolean()
  canViewAnalytics?: boolean;
}
