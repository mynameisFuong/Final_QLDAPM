import {
  Controller,
  Get,
  Header,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Public } from '../../common/decorators/public.decorator';

@Public()
@Controller('health')
export class HealthController {
  private databaseProbe?: Promise<unknown>;

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  health() {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async readiness() {
    // Share an outstanding probe; a stalled database must not accumulate queries.
    if (!this.databaseProbe) {
      const probe = this.prisma.$queryRaw`SELECT 1`;
      this.databaseProbe = Promise.resolve(probe).finally(() => {
        this.databaseProbe = undefined;
      });
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.databaseProbe,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Probe timeout')), 3000);
        }),
      ]);
      return { status: 'ready' };
    } catch {
      // No connection details, credentials, accounts or provider errors in output.
      throw new ServiceUnavailableException('Not ready');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
