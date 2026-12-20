import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CrmChannel } from '@prisma/client';
import { McpScope } from '../../common/decorators/mcp-scope.decorator';
import { selectedMcpOrg } from '../../common/mcp-org';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import {
  EmployeePerformanceQuery,
  ResolvePerformanceConversationDto,
} from './dto/employee-performance.dto';
import { EmployeePerformanceService } from './employee-performance.service';
@Controller('crm/employee-performance')
export class EmployeePerformanceController {
  constructor(private readonly performance: EmployeePerformanceService) {}
  @Get('employees') employees(
    @CurrentUser() user: AuthenticatedUser,
    @Query() q: EmployeePerformanceQuery,
  ) {
    return this.performance.report(user.id, q);
  }
  @Get('ranking') ranking(
    @CurrentUser() user: AuthenticatedUser,
    @Query() q: EmployeePerformanceQuery,
  ) {
    return this.performance.report(user.id, q);
  }
  @McpScope('reports:read')
  @Get('summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query() q: EmployeePerformanceQuery,
  ) {
    return this.performance.report(user.id, q, true, selectedMcpOrg(user));
  }
  @Post('conversations/:channel/:id/resolution') resolution(
    @CurrentUser() user: AuthenticatedUser,
    @Param('channel', new ParseEnumPipe(CrmChannel)) channel: CrmChannel,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolvePerformanceConversationDto,
  ) {
    return this.performance.resolve(user.id, channel, id, dto);
  }
}
