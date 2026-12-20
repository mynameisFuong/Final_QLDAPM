import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedUser } from './types/authenticated-user.interface';

export function selectedMcpOrg(user: AuthenticatedUser): string | undefined {
  if (!user?.delegated) return undefined;
  if (!user.delegated.orgId)
    throw new ForbiddenException({ error: 'MCP_ORGANIZATION_REQUIRED' });
  return user.delegated.orgId;
}
