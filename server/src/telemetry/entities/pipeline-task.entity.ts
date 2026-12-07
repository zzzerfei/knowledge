import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** 管线阶段：RAG 向量化 / 文档级检索索引 / 图谱建图 */
export type PipelineStage = 'rag' | 'search' | 'kg';

/** 任务结果；failed 才写 error 详情 */
export type PipelineTaskStatus = 'success' | 'failed';

/**
 * 发布管线任务记录（PostgreSQL kh_pipeline_task）
 *
 * <p>每篇文档每个阶段一行，供管理后台回答：哪篇文档在哪一步失败、失败原因、耗时。</p>
 * <p>写入失败不能影响主流程，记录逻辑在 TelemetryService 内部吞掉异常。</p>
 */
@Entity('kh_pipeline_task')
export class PipelineTaskEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  /** 文档 ID；删除类任务没有文档时为空 */
  @Index()
  @Column({
    name: 'document_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  documentId?: string | null;

  @Column({ type: 'varchar', length: 16 })
  stage: PipelineStage;

  @Column({ type: 'varchar', length: 16 })
  status: PipelineTaskStatus;

  /** 成功时的补充信息，如 chunks=12；失败时为空 */
  @Column({ type: 'varchar', length: 200, nullable: true })
  detail?: string | null;

  @Column({ type: 'text', nullable: true })
  error?: string | null;

  @Column({ name: 'latency_ms', type: 'int', default: 0 })
  latencyMs: number;

  @Index()
  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
