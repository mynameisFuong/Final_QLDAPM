import { IsArray, IsOptional, IsString } from 'class-validator';

export class SyncInboxDto {
  /** Narrows the sync to specific internal Page row ids; omitted = every linked Page. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pageIds?: string[];
}
