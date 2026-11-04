import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateWebhookAppDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  /**
   * Set to share the app with an organization the caller administers: every
   * admin there can manage it and it receives every member's events. Omit for
   * a personal app.
   */
  @IsOptional()
  @IsString()
  @MaxLength(36)
  orgId?: string;
}
