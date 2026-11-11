import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { CustomersService } from './customers.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { UpdateTagsDto } from './dto/update-tags.dto';

// Protected by the global JwtAuthGuard (see AuthModule).
@Controller('crm/customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ListCustomersDto,
  ) {
    return this.customersService.findAll(user.id, filters);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateNoteDto,
  ) {
    return this.customersService.addNote(user.id, id, dto);
  }

  @Patch(':id/tags')
  updateTags(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateTagsDto,
  ) {
    return this.customersService.updateTags(user.id, id, dto);
  }
}
