import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { MessageOriginDto } from '../../crm/dto/employee-performance.dto';

export class SendInboxMessageDto extends MessageOriginDto {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  /** Facebook Page id (not our internal row id). */
  @IsString()
  @IsNotEmpty()
  pageId: string;

  /** The customer's Facebook PSID. */
  @IsString()
  @IsNotEmpty()
  recipientId: string;

  /**
   * Optional when a file is attached — a file on its own is a valid message.
   * Still required for a text-only send, which the controller enforces.
   */
  @IsOptional()
  @IsString()
  message?: string;
}

export class SimulateInboxReplyDto {
  @IsUUID()
  threadId: string;

  @IsUUID('4')
  requestId: string;

  @IsString()
  @MaxLength(2000)
  message: string;
}
