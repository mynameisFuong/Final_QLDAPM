import { IsOptional, IsUUID } from 'class-validator';

export class SyncZaloInboxDto {
  /** Narrows the sync to one nick; omitted syncs every connected nick. */
  @IsOptional()
  @IsUUID()
  accountId?: string;
}
