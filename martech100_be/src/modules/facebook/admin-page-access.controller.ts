import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  ApprovePageAccessRequestDto,
  ListPageAccessRequestsDto,
} from './dto/admin-page-access.dto';
import { PageAccessService } from './page-access.service';

@Controller('admin/page-access')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.admin)
export class AdminPageAccessController {
  constructor(private readonly pageAccess: PageAccessService) {}

  @Get('requests')
  list(@Query() query: ListPageAccessRequestsDto) {
    return this.pageAccess.listRequests(query.status, query.page, query.limit);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ApprovePageAccessRequestDto,
  ) {
    return this.pageAccess.approve(id, user.id, dto);
  }

  @Patch(':id/permissions')
  @HttpCode(HttpStatus.OK)
  updatePermissions(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,
    @Body() dto: ApprovePageAccessRequestDto,
  ) {
    return this.pageAccess.updatePermissions(id, dto);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Param('id', new ParseUUIDPipe({ version: '4' }))
    id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.pageAccess.reject(id, user.id);
  }
}
