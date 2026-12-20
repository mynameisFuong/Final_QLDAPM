import { CrmAccessModule } from '../crm/crm-access.module';
import { Module } from '@nestjs/common';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { FacebookModule } from '../facebook/facebook.module';
import { FbGraphModule } from '../fb-graph/fb-graph.module';
import { FbTokenModule } from '../fb-token/fb-token.module';
import { InsightsAdsService } from './insights-ads.service';
import { InsightsMetricRegistry } from './insights-metric.registry';
import { InsightsQueryService } from './insights-query.service';
import { InsightsSyncService } from './insights-sync.service';
import { InsightsController } from './insights.controller';
import { InsightsCron } from './insights.cron';

@Module({
  imports: [CrmAccessModule, FbGraphModule, FacebookModule, FbTokenModule],
  controllers: [InsightsController],
  providers: [
    InsightsMetricRegistry,
    InsightsSyncService,
    InsightsQueryService,
    InsightsAdsService,
    InsightsCron,
    TokenEncryptionService,
  ],
  exports: [InsightsSyncService, InsightsQueryService],
})
export class InsightsModule {}
