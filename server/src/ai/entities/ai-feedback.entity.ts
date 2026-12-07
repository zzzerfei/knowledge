import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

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
  @Column({ name: 'trace_id', type: 'varchar', length: 32, nullable: true })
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

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;
}
