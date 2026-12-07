import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { MqModule } from "../mq/mq.module";
import { PipelineModule } from "../pipeline/pipeline.module";
import { DocumentEntity } from "../document/entities/document.entity";
import { ObservabilityController } from "./observability.controller";
import { ObservabilityService } from "./observability.service";

/**
 * 管理后台「系统状态」
 *
 * <p>观测数据来自各模块已有的只读能力（ES count、Neo4j 统计、队列 API），
 * 不新建独立客户端，避免重复连接与配置漂移。</p>
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([DocumentEntity]),
    PipelineModule,
    MqModule,
  ],
  controllers: [ObservabilityController],
  providers: [ObservabilityService],
})
export class ObservabilityModule {}
