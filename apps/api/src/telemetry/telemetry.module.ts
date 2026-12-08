import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AiCallLogEntity } from "./entities/ai-call-log.entity";
import { PipelineTaskEntity } from "./entities/pipeline-task.entity";
import { TraceSpanEntity } from "./entities/trace-span.entity";
import { TelemetryService } from "./telemetry.service";

/** 运行数据记录：被管线与 AI 模块共用，不依赖业务模块，避免循环依赖 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      PipelineTaskEntity,
      AiCallLogEntity,
      TraceSpanEntity,
    ]),
  ],
  providers: [TelemetryService],
  exports: [TelemetryService],
})
export class TelemetryModule {}
