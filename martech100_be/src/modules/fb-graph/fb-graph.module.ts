import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { FbGraphService } from './fb-graph.service';

@Module({
  imports: [HttpModule],
  providers: [FbGraphService],
  exports: [FbGraphService],
})
export class FbGraphModule {}
