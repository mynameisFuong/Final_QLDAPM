import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

// Scope consent never bypasses the existing route, source and membership ACLs.
export const mcpTokenScopes = [
  'account:read',
  'contacts:read',
  'contacts:write',
  'contacts:pii',
  'messages:read',
  'messages:write',
  'campaigns:read',
  'campaigns:write',
  'reports:read',
  'tiktok:read',
  'youtube:read',
  'webhooks:read',
  'preferences:read',
  'preferences:write',
] as const;

export class CreateMcpTokenDto {
  @IsUUID()
  orgId: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(mcpTokenScopes.length)
  @IsIn(mcpTokenScopes, { each: true })
  scopes: string[];

  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays: number;

  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}

export class RevokeMcpTokenDto {
  @IsUUID()
  id: string;
}
