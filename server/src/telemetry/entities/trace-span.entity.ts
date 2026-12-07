import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from "typeorm";
import { bigintTransformer } from "../../common/transformers/bigint.transformer";

/**
 * 一次问答的阶段耗时（PostgreSQL kh_chat_trace_span）
 *
 * <p>相当于一个极简版 span 表：同一次问答共用一个 trace_id，
 * 每行记录一个阶段（query 向量化 / BM25 / kNN / RRF / rerank / 整轮）。
 * 只存耗时与计数，不存 query 原文和文档正文。</p>
 */
@Entity("kh_chat_trace_span")
export class TraceSpanEntity {
  @PrimaryColumn({ type: "bigint", transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({ name: "trace_id", type: "varchar", length: 32 })
  traceId: string;

  @Column({ name: "session_id", type: "bigint", nullable: true })
  sessionId?: string | null;

  @Column({ type: "varchar", length: 32 })
  name: string;

  @Column({ name: "latency_ms", type: "int", default: 0 })
  latencyMs: number;

  @Column({ type: "boolean", default: true })
  ok: boolean;

  /** 计数类细节，例如 in=20,out=20；不放原文 */
  @Column({ type: "varchar", length: 200, nullable: true })
  detail?: string | null;

  @Index()
  @CreateDateColumn({ name: "created_at", type: "timestamp" })
  createdAt: Date;
}
