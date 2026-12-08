import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/**
 * 反馈提升的评测用例（PostgreSQL kh_eval_case）。
 *
 * <p>数据库只保存管理端工作集；导出命令再把已提升的用例写成版本化 JSON，
 * eval:ci 读文件而不是直接读库，保证评测可复现。</p>
 */
@Entity('kh_eval_case')
export class EvalCaseEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Column({
    name: 'feedback_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  feedbackId: string;

  @Column({
    name: 'message_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  messageId: string;

  @Column({ type: 'text' })
  question: string;

  @Column({ type: 'text' })
  answer: string;

  @Column({ type: 'boolean', default: true })
  answerable: boolean;

  @Column({ name: 'gold_doc_titles', type: 'jsonb', default: () => "'[]'::jsonb" })
  goldDocTitles: string[];

  @Column({ name: 'key_points', type: 'jsonb', default: () => "'[]'::jsonb" })
  keyPoints: string[];

  @Column({
    name: 'must_not_contain',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  mustNotContain: string[];

  /** 导出批次；为空表示还在工作集里 */
  @Column({ name: 'export_batch', type: 'varchar', length: 64, nullable: true })
  exportBatch?: string | null;

  @Column({ name: 'exported_at', type: 'timestamp', nullable: true })
  exportedAt?: Date | null;

  @Column({
    name: 'created_by',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  createdBy?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
