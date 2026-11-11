import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import type { Prisma, ZaloFriendSyncStatus } from '@prisma/client';
import type { ZaloCustomerIdentity } from '../zalo-customer-identity.resolver';

export class ZaloFriendScopeDto {
  @IsOptional()
  @ValidateIf((_object, value) => value !== 'ALL')
  @IsUUID()
  accountId?: string;
}

export class ListZaloFriendsDto extends ZaloFriendScopeDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  search?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 25;
}

export class ZaloFriendSourceDto {
  friendId: string;
  accountId: string;
  accountName: string | null;
  tags: { id: string; name: string; color: string }[];
}

export class ZaloFriendResponseDto {
  sourceAccountId: string;
  avatarFallbackUrl: string | null;
  dataStatus: string;
  tags: { id: string; name: string; color: string }[];
  identity?: ZaloCustomerIdentity;
  id: string;
  accountId: string;
  zaloUserId: string;
  name: string | null;
  avatar: string | null;
  conversationId: string | null;
  profile: Prisma.JsonValue;
  lastSeenAt: Date;
  syncedAt: Date;
  sources: ZaloFriendSourceDto[];
}

export class UpdateZaloFriendTagsDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  tags: string[];
}

export class ZaloFriendsResponseDto {
  items: ZaloFriendResponseDto[];
  /** Counts account/friend relationships, not deduplicated people. */
  total: number;
  page: number;
  limit: number;
}

export class ZaloFriendSyncResponseDto {
  accountId: string;
  runId: string | null;
  status: ZaloFriendSyncStatus;
  processed: number;
  page: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  lastSuccessAt: Date | null;
  errorCode: string | null;
}

export class ZaloFriendSyncAcceptedDto {
  runId: string;
  status: 'QUEUED';
  accountIds: string[];
}
