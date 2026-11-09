import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FbTokenService } from './fb-token.service';

@Injectable()
export class FbTokenCron {
  private readonly logger = new Logger(FbTokenCron.name);

  constructor(private readonly fbTokenService: FbTokenService) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleExpiringTokens() {
    this.logger.log('Running nightly Facebook token expiry sweep');
    await this.fbTokenService.refreshExpiringTokens();
  }
}
