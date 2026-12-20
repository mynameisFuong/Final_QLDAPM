import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  Matches,
  MinLength,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { BULK_DEFAULT_INTERVAL_MS, BULK_MAX_LANES } from './zalo-bulk.types';

const toAccountIds = ({ value }: { value: unknown }) => {
  if (Array.isArray(value) || typeof value !== 'string') return value;
  const text = value.trim();
  if (text.startsWith('['))
    try {
      return JSON.parse(text);
    } catch {
      return value;
    }
  return text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
};

export class ImportZaloBulkDto {
  @IsUUID('4')
  requestId: string;

  @ValidateIf((object) => object.accountId !== undefined)
  @IsUUID()
  accountId?: string;

  @ValidateIf(
    (object, value) => value !== undefined || object.accountId === undefined,
  )
  @Transform(toAccountIds)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_MAX_LANES)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  accountIds?: string[];

  @IsString()
  @MaxLength(120)
  name: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2_147_483_647, { each: true })
  messageOrder?: number[];

  @Type(() => Number)
  @IsInt()
  @Min(10_000)
  @Max(3_600_000)
  intervalMs: number = BULK_DEFAULT_INTERVAL_MS;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  scheduledAt?: string;
}

export class ScheduleBulkDto {
  @IsOptional()
  @IsUUID('4')
  approvalId?: string;

  @IsString()
  @MaxLength(40)
  scheduledAt: string;
}

export class BulkPageDto {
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
  limit: number = 50;
}

export class BulkRecipientsDto extends BulkPageDto {
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeMessages: boolean = true;
}

export class BulkApprovalIntentDto {
  @IsUUID('4')
  orgId: string;

  @IsIn(['schedule', 'cancel'])
  action: 'schedule' | 'cancel';

  @ValidateIf(
    (dto) => dto.action === 'schedule' || dto.scheduledAt !== undefined,
  )
  @IsString()
  @MaxLength(40)
  scheduledAt?: string;
}

export class CreateBulkApprovalDto extends BulkApprovalIntentDto {
  @Matches(/^[a-f0-9]{64}$/)
  snapshot: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password: string;
}

export class CancelBulkDto {
  @IsOptional()
  @IsUUID('4')
  approvalId?: string;
}
