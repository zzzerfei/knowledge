import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** 文档评论（kh_comment），parent_id 支持一级回复 */
@Entity('kh_comment')
export class DocumentCommentEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({
    name: 'document_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  documentId: string;

  @Column({ name: 'user_id', type: 'bigint', transformer: bigintTransformer })
  userId: string;

  /** 冗余用户名，避免列表逐条查用户表 */
  @Column({ name: 'user_name', type: 'varchar', length: 50 })
  userName: string;

  @Column({ type: 'varchar', length: 2000 })
  content: string;

  @Column({
    name: 'parent_id',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  parentId?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @Column({ type: 'boolean', default: false })
  deleted: boolean;
}
