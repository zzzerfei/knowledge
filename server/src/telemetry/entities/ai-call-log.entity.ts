import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from "typeorm";
import { bigintTransformer } from "../../common/transformers/bigint.transformer";

/** AI 调用场景：主对话 / 意图识别 / 切题评估 / 检索改写 / KG 抽取 / 向量化 */
export type AiCallScene =
  "chat" | "intent" | "grade" | "rewrite" | "kg_extract" | "embedding";

/**
 * AI 调用记录（PostgreSQL kh_ai_call_log）
 *
 * <p>只存计数与耗时，不存 prompt / 正文，避免把用户问题和文档内容搬进观测表。</p>
 * <p>token 来自模型返回的 usage_metadata；拿不到时记 0，页面上按「已上报 token」统计。</p>
 */
@Entity("kh_ai_call_log")
export class AiCallLogEntity {
  @PrimaryColumn({ type: "bigint", transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({
    name: "session_id",
    type: "bigint",
    nullable: true,
    transformer: bigintTransformer,
  })
  sessionId?: string | null;

  /** 与 kh_chat_trace_span 同值，用于把 token / 耗时挂到同一次问答上 */
  @Index()
  @Column({ name: "trace_id", type: "varchar", length: 32, nullable: true })
  traceId?: string | null;

  @Index()
  @Column({ type: "varchar", length: 24 })
  scene: AiCallScene;

  @Column({ type: "varchar", length: 64, default: "" })
  model: string;

  @Column({ name: "prompt_tokens", type: "int", default: 0 })
  promptTokens: number;

  /** 本轮模型调用次数；>1 时 prompt_tokens 是多次调用的累加值 */
  @Column({ name: "llm_calls", type: "int", default: 0 })
  llmCalls: number;

  /** 单次调用的最大 prompt tokens；判断上下文大小用它，而不是累加值 */
  @Column({ name: "prompt_tokens_peak", type: "int", default: 0 })
  promptTokensPeak: number;

  @Column({ name: "completion_tokens", type: "int", default: 0 })
  completionTokens: number;

  @Column({ name: "latency_ms", type: "int", default: 0 })
  latencyMs: number;

  @Column({ type: "boolean", default: true })
  ok: boolean;

  @Column({ type: "text", nullable: true })
  error?: string | null;

  @Index()
  @CreateDateColumn({ name: "created_at", type: "timestamp" })
  createdAt: Date;
}
