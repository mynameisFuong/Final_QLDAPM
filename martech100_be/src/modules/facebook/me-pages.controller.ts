import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { UpdatePageStatusDto } from './dto/update-page-status.dto';
import { PageAccessService } from './page-access.service';

@Controller('me/pages')
@UseGuards(JwtAuthGuard)
export class MePagesController {
  constructor(private readonly pageAccess: PageAccessService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.pageAccess.getMyApprovedPages(user.id);
  }

  /**
   * Page-wide kill switch: `isActive: false` blocks every action on the
   * Page (post, send message, reply comment...) regardless of individual
   * permissions. Open to a system admin or an org admin who owns the
   * Facebook connection — enforced inside the service, not a route guard,
   * since org admins aren't `@Roles(UserRole.admin)`.
   */
  @Patch(':id/status')
  @HttpCode(HttpStatus.OK)
  setStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePageStatusDto,
  ) {
    return this.pageAccess.setPageActive(user.id, id, dto.isActive);
  }
}
