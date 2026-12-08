import { Module } from '@nestjs/common';
import { MqModule } from '../mq/mq.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [PipelineModule, MqModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
