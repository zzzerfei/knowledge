import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** open 待处理 / triaged 已处理 / dismissed 已忽略 */
export type FeedbackStatus = 'open' | 'triaged' | 'dismissed';

/** 回答反馈（PostgreSQL kh_ai_feedback）：一条消息一个用户只保留一条评价 */
@Entity('kh_ai_feedback')
export class AiFeedbackEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Column({
    name: 'message_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  messageId: string;

  @Column({
    name: 'session_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  sessionId: string;

  /** 冗余存一份 traceId，便于直接跳到该轮链路 */
  @Column({ name: 'trace_id', type: 'varchar', length: 64, nullable: true })
  traceId?: string | null;

  @Column({
    name: 'user_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  userId: string;

  /** 1 点赞，-1 点踩 */
  @Column({ type: 'smallint' })
  rating: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason?: string | null;

  /** 管理端处理状态 */
  @Column({ type: 'varchar', length: 16, default: 'open' })
  status: FeedbackStatus;

  @Column({ name: 'admin_note', type: 'text', nullable: true })
  adminNote?: string | null;

  @Column({
    name: 'handled_by',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  handledBy?: string | null;

  @Column({ name: 'handled_at', type: 'timestamp', nullable: true })
  handledAt?: Date | null;

  /** 已提升到的评测用例；唯一约束在 kh_eval_case.feedback_id */
  @Column({
    name: 'promoted_case_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  promotedCaseId?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
