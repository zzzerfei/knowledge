import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { nextSnowflakeId } from "../common/snowflake-id";
import { currentTraceId } from "../observability/trace-context";
import {
  AiCallLogEntity,
  type AiCallScene,
} from "./entities/ai-call-log.entity";
import {
  PipelineTaskEntity,
  type PipelineStage,
  type PipelineTaskStatus,
} from "./entities/pipeline-task.entity";
import { TraceSpanEntity } from "./entities/trace-span.entity";

export type RecordPipelineTaskInput = {
  documentId?: string | null;
  stage: PipelineStage;
  status: PipelineTaskStatus;
  detail?: string | null;
  error?: string | null;
  latencyMs: number;
};

export type RecordAiCallInput = {
  sessionId?: string | null;
  /** 默认取当前异步上下文的 traceId，跨上下文调用时显式传入 */
  traceId?: string | null;
  scene: AiCallScene;
  model?: string;
  promptTokens?: number;
  /** 本轮模型调用次数，用于区分「累加值」和「单次上下文」 */
  llmCalls?: number;
  /** 单次调用的最大 prompt tokens */
  promptTokensPeak?: number;
  completionTokens?: number;
  latencyMs: number;
  ok?: boolean;
  error?: string | null;
};

export type RecordSpanInput = {
  name: string;
  latencyMs: number;
  traceId?: string | null;
  sessionId?: string | null;
  ok?: boolean;
  detail?: string | null;
};

/**
 * 运行数据记录（管线任务 / AI 调用）
 *
 * <p>两条原则：</p>
 * <ul>
 *   <li>记录失败不能影响业务主流程，统一 catch 后打 warn</li>
 *   <li>只存结构化计数，不落 prompt 与正文，避免观测表变成隐私副本</li>
 * </ul>
 */
@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);

  constructor(
    @InjectRepository(PipelineTaskEntity)
    private readonly tasks: Repository<PipelineTaskEntity>,
    @InjectRepository(AiCallLogEntity)
    private readonly calls: Repository<AiCallLogEntity>,
    @InjectRepository(TraceSpanEntity)
    private readonly spans: Repository<TraceSpanEntity>,
  ) {}

  async recordPipelineTask(input: RecordPipelineTaskInput): Promise<void> {
    try {
      await this.tasks.insert({
        id: nextSnowflakeId(),
        documentId: input.documentId ?? null,
        stage: input.stage,
        status: input.status,
        detail: input.detail?.slice(0, 200) ?? null,
        error: input.error?.slice(0, 2000) ?? null,
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
      });
    } catch (error) {
      this.logger.warn(
        `管线任务记录失败（不影响主流程）：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * 记录一个阶段耗时。没有 traceId 时直接跳过：
   * 说明这次调用不在问答链路里（例如检索消融脚本），不需要落库。
   */
  async recordSpan(input: RecordSpanInput): Promise<void> {
    const traceId = input.traceId ?? currentTraceId();
    if (!traceId) return;
    try {
      await this.spans.insert({
        id: nextSnowflakeId(),
        traceId,
        sessionId: input.sessionId ?? null,
        name: input.name.slice(0, 32),
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
        ok: input.ok ?? true,
        detail: input.detail?.slice(0, 200) ?? null,
      });
    } catch (error) {
      this.logger.warn(
        `阶段耗时记录失败（不影响主流程）：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async recordAiCall(input: RecordAiCallInput): Promise<void> {
    try {
      await this.calls.insert({
        id: nextSnowflakeId(),
        sessionId: input.sessionId ?? null,
        traceId: input.traceId ?? currentTraceId() ?? null,
        scene: input.scene,
        model: (input.model ?? "").slice(0, 64),
        promptTokens: Math.max(0, Math.round(input.promptTokens ?? 0)),
        llmCalls: Math.max(0, Math.round(input.llmCalls ?? 0)),
        promptTokensPeak: Math.max(0, Math.round(input.promptTokensPeak ?? 0)),
        completionTokens: Math.max(0, Math.round(input.completionTokens ?? 0)),
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
        ok: input.ok ?? true,
        error: input.error?.slice(0, 2000) ?? null,
      });
    } catch (error) {
      this.logger.warn(
        `AI 调用记录失败（不影响主流程）：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
