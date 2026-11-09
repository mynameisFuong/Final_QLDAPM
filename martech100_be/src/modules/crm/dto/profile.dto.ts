import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsEnum,
  IsHexColor,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { CrmChannel } from '@prisma/client';
import { OmitType } from '@nestjs/mapped-types';

export class ProfileListDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
  @IsOptional()
  @IsEnum(CrmChannel)
  channel?: CrmChannel;
  @IsOptional()
  @IsUUID()
  tagId?: string;
  @IsOptional()
  @IsUUID()
  assignedTo?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string | null;
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  avatarUrl?: string | null;
  @IsInt()
  @Min(0)
  version: number;
}

export class CreateProfileDto extends OmitType(UpdateProfileDto, [
  'version',
] as const) {}

export class AssignProfileDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  assignedTo: string | null;
  @IsInt()
  @Min(0)
  version: number;
}

export class ProfileTagsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  tags: string[];
  @IsInt()
  @Min(0)
  version: number;
}

export class ProfileNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content: string;
}

export class ProfileIdentityDto {
  @IsEnum(CrmChannel)
  channel: CrmChannel;
  @IsUUID()
  accountId: string;
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  externalId: string;
}

export class LinkIdentityDto {
  @IsUUID()
  identityId: string;
  @IsUUID()
  fromProfileId: string;
  @IsInt()
  @Min(0)
  version: number;
  @IsInt()
  @Min(0)
  fromVersion: number;
}

export class SplitIdentityDto {
  @IsUUID()
  identityId: string;
  @IsInt()
  @Min(0)
  version: number;
}

export enum CrmDataset {
  FACEBOOK = 'FACEBOOK',
  ZALO_FRIENDS = 'ZALO_FRIENDS',
  ZALO_CONVERSATIONS = 'ZALO_CONVERSATIONS',
}
export class SyncProfilesDto {
  @IsEnum(CrmDataset)
  dataset: CrmDataset;
  @IsOptional()
  @IsUUID()
  after?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class CrmTagDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;
  @IsOptional()
  @IsHexColor()
  color?: string;
}

export class InteractionQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;
  @IsOptional()
  @IsString()
  @MaxLength(400)
  cursor?: string;
}
