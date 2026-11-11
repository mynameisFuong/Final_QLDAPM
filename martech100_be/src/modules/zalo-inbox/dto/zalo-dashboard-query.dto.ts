import { Transform } from 'class-transformer';
import { IsArray, IsISO8601, IsOptional, IsUUID } from 'class-validator';

/**
 * Query-string arrays arrive as a single string when exactly one value was
 * sent (e.g. `?accountIds=a`) and as a string[] only with 2+ repeats — this
 * normalizes both (and a missing param) into `string[] | undefined`.
 */
function toArray({ value }: { value: unknown }): string[] | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [value as string];
}

export class ZaloDashboardQueryDto {
  /** Narrows every metric to conversations carrying this tag. */
  @IsOptional()
  @IsUUID()
  tagId?: string;

  /** Narrows every metric to messages sent on/after this date (inclusive). */
  @IsOptional()
  @IsISO8601()
  dateFrom?: string;

  /** Narrows every metric to messages sent on/before this date (inclusive). */
  @IsOptional()
  @IsISO8601()
  dateTo?: string;
}

export class ZaloDashboardDailyQueryDto {
  /** Narrows the timeline to conversations carrying this tag. */
  @IsOptional()
  @IsUUID()
  tagId?: string;

  /** Narrows the timeline to these nicks only — mirrors the FE's nick filter. */
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsUUID('4', { each: true })
  accountIds?: string[];

  /** Narrows the timeline to nicks owned by these members — mirrors the FE's owner filter. */
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsUUID('4', { each: true })
  ownerUserIds?: string[];

  /** First day of the timeline (inclusive). */
  @IsISO8601()
  dateFrom!: string;

  /** Last day of the timeline (inclusive). */
  @IsISO8601()
  dateTo!: string;
}

export class ZaloBulkDashboardQueryDto {
  /** Narrows stats to campaigns sent from these nicks only — mirrors the FE's nick filter. */
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsUUID('4', { each: true })
  accountIds?: string[];

  /** Narrows stats to campaigns launched by these members — mirrors the FE's owner filter. */
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsUUID('4', { each: true })
  ownerUserIds?: string[];

  /** Narrows stats to campaigns created on/after this date (inclusive). */
  @IsOptional()
  @IsISO8601()
  dateFrom?: string;

  /** Narrows stats to campaigns created on/before this date (inclusive). */
  @IsOptional()
  @IsISO8601()
  dateTo?: string;
}
