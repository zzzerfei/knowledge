import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../common/transformers/bigint.transformer';

/** 文档分类（PostgreSQL kh_category），支持两级以上树形结构 */
@Entity('kh_category')
export class CategoryEntity {
  /** 雪花 ID */
  @PrimaryColumn({ type: 'bigint', transformer: bigintTransformer })
  id: string;

  /** 分类名称 */
  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** 父分类 ID，0 表示根节点 */
  @Column({
    name: 'parent_id',
    type: 'bigint',
    default: 0,
    transformer: bigintTransformer,
  })
  parentId: string;

  /** 排序值，越小越靠前 */
  @Column({ type: 'int', default: 0 })
  sort: number;

  /** 描述 */
  @Column({ type: 'varchar', length: 500, nullable: true })
  description?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  /** 逻辑删除 */
  @Column({ type: 'boolean', default: false })
  deleted: boolean;
}
