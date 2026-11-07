import { IsEnum } from 'class-validator';
import { OrganizationMemberRole } from '@prisma/client';

export class UpdateMemberRoleDto {
  @IsEnum(OrganizationMemberRole)
  role: OrganizationMemberRole;
}
