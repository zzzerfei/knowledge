import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** 文档分享链接（kh_share），code 为对外唯一短码 */
@Entity('kh_share')
export class ShareEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({
    name: 'document_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  documentId: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 32 })
  code: string;

  /** 有值即表示需要访问密码 */
  @Column({ name: 'password_hash', type: 'varchar', nullable: true })
  passwordHash?: string | null;

  /** 为空表示永久有效 */
  @Column({ name: 'expire_at', type: 'timestamp', nullable: true })
  expireAt?: Date | null;

  @Column({
    name: 'created_by',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  createdBy?: string | null;

  @Column({ type: 'boolean', default: false })
  revoked: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
