import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/**
 * 文档历史版本（kh_document_version）
 *
 * <p>正文直接存 TEXT，而不是引用 Mongo 快照：</p>
 * <p>每次保存都新建 Mongo 文档会让正文表膨胀且难以清理；版本表只在
 * "内容真正变化"时写入一行，数据量可控。</p>
 */
@Entity('kh_document_version')
export class DocumentVersionEntity {
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  @Index()
  @Column({
    name: 'document_id',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  documentId: string;

  /** 业务版本号，从 1 递增 */
  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'varchar', nullable: true })
  summary?: string | null;

  @Column({ name: 'word_count', type: 'int', default: 0 })
  wordCount: number;

  @Column({
    name: 'created_by',
    type: 'bigint',
    nullable: true,
    transformer: bigintTransformer,
  })
  createdBy?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;
}
