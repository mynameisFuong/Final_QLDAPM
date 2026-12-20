import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { BulkCreateUsersDto } from './dto/bulk-create-users.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

// JwtAuthGuard runs globally (see AuthModule); RolesGuard adds the @Roles() check.
@UseGuards(RolesGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @McpScope('account:read')
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.findOne(user.id);
  }

  @Roles(UserRole.admin)
  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateUserDto) {
    return this.usersService.createManagedUser(user.id, dto);
  }

  @Roles(UserRole.admin)
  @Post('bulk')
  createBulk(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkCreateUsersDto,
  ) {
    return this.usersService.createManagedUsersBulk(user.id, dto.users);
  }

  @Roles(UserRole.admin)
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.findAllManagedUsers(user.id);
  }

  @Roles(UserRole.admin)
  @Get(':id')
  findOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.usersService.findManagedAdmin(user.id, id);
  }

  @Roles(UserRole.admin)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.updateManagedAdmin(user.id, id, dto);
  }

  @Roles(UserRole.admin)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.usersService.removeManagedAdmin(user.id, id);
  }
}
