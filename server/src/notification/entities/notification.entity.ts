import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** 站内通知（kh_notification） */
@Entity('kh_notification')
export class NotificationEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({ name: 'user_id', type: 'bigint', transformer: bigintTransformer })
  userId: string;

  /** like / comment / system */
  @Column({ type: 'varchar', length: 20, default: 'system' })
  type: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  content?: string | null;

  @Column({
    name: 'document_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  documentId?: string | null;

  @Column({
    name: 'sender_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  senderId?: string | null;

  @Column({ name: 'sender_name', type: 'varchar', length: 50, nullable: true })
  senderName?: string | null;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
