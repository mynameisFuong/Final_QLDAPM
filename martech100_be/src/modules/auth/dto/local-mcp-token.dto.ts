import { ArrayMaxSize, ArrayNotEmpty, IsIn, IsUUID } from 'class-validator';

const localMcpScopes = [
  'campaigns:write',
  'contacts:read',
  'contacts:write',
  'messages:read',
  'messages:write',
  'reports:read',
  'tiktok:read',
  'webhooks:read',
  'youtube:read',
] as const;

export class LocalMcpTokenDto {
  @IsUUID()
  orgId: string;

  @ArrayNotEmpty()
  @ArrayMaxSize(localMcpScopes.length)
  @IsIn(localMcpScopes, { each: true })
  scopes: (typeof localMcpScopes)[number][];
}
