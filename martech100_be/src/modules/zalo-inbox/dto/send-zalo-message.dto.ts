import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MessageOriginDto } from '../../crm/dto/employee-performance.dto';

export class ZaloMentionDto {
  @IsInt()
  @Min(0)
  pos: number;

  @IsString()
  @IsNotEmpty()
  uid: string;

  @IsInt()
  @Min(1)
  len: number;
}

export class SendZaloMessageDto extends MessageOriginDto {
  /** Opt in to durable, idempotent C1 send state (also accepts multipart UUID string). */
  @IsOptional()
  @IsUUID('4')
  requestId?: string;
  /** Which linked nick sends the reply. */
  @IsUUID()
  accountId: string;

  /** Zalo's thread id: the peer's uid for a 1-1 chat, the group id for a group. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  threadId: string;

  /**
   * Optional when a file is attached — a file on its own is a valid message.
   * Still required for a text-only send, which the controller enforces.
   */
  @IsOptional()
  @IsString()
  @MaxLength(4_000)
  message?: string;

  /** @mentions inside `message` — group chats only; Zalo ignores them in a 1-1 thread. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ZaloMentionDto)
  mentions?: ZaloMentionDto[];
}
