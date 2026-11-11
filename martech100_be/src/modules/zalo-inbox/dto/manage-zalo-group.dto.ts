import { Transform, Type } from 'class-transformer';
import { ZALO_GROUP_MAX_MEMBERS_PER_REQUEST } from '../../zalo-personal/zalo-personal.connector';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class ZaloGroupActionDto {
  @IsUUID('4') requestId!: string;
  @Equals(true) confirm!: boolean;
}
export class ZaloGroupMembersDto extends ZaloGroupActionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ZALO_GROUP_MAX_MEMBERS_PER_REQUEST)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^[1-9]\d{0,31}$/, { each: true })
  memberIds!: string[];
}
export class CreateZaloGroupDto extends ZaloGroupMembersDto {
  @IsUUID('4') sourceAccountId!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}
export class RenameZaloGroupDto extends ZaloGroupActionDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
}
export class ZaloGroupAvatarDto {
  @IsUUID('4') requestId!: string;
  @Transform(({ value }) => (value === 'true' ? true : value))
  @Equals(true)
  confirm!: boolean;
}
export class SearchZaloGroupCandidatesDto {
  @IsUUID('4') sourceAccountId!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 20;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page = 1;
}
