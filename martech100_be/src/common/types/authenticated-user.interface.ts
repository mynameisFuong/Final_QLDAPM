import { UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  delegated?: { orgId?: string; scopes: string[] };
}
