import { Controller, Get } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';

@Public()
@Controller()
export class AppController {
  @Get()
  status() {
    return {
      status: 'ok',
      service: 'martech100-be',
      health: '/api/v1/health',
    };
  }
}
