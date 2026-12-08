import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from "typeorm";
import { bigintTransformer } from "../../common/transformers/bigint.transformer";

/** 切分策略：fixed 按长度递归切；heading 优先按标题层级切 */
export type ChunkStrategy = "fixed" | "heading";

/**
 * 知识库（PostgreSQL kh_library）
 *
 * <p>同时承担两件事：</p>
 * <ol>
 *   <li>检索权限边界：is_public / owner_id / team_id 决定谁能检索到库内文档</li>
 *   <li>入库与检索参数：切分策略、块大小、默认 topK / 分数下限 / 是否精排</li>
 * </ol>
 */
@Entity("kh_library")
export class LibraryEntity {
  /** 雪花 ID */
  @PrimaryColumn({ type: "bigint", transformer: bigintTransformer })
  id: string;

  /** 库名称 */
  @Column({ type: "varchar", length: 100 })
  name: string;

  /** 描述 */
  @Column({ type: "varchar", length: 500, nullable: true })
  description?: string | null;

  /** 负责人 */
  @Column({
    name: "owner_id",
    type: "bigint",
    nullable: true,
    transformer: bigintTransformer,
  })
  ownerId?: string | null;

  /** 所属团队 */
  @Column({
    name: "team_id",
    type: "bigint",
    nullable: true,
    transformer: bigintTransformer,
  })
  teamId?: string | null;

  /** 是否全员可读 */
  @Column({ name: "is_public", type: "boolean", default: false })
  isPublic: boolean;

  /** 切分策略 */
  @Column({
    name: "chunk_strategy",
    type: "varchar",
    length: 20,
    default: "fixed",
  })
  chunkStrategy: ChunkStrategy;

  /** 目标块大小（token） */
  @Column({ name: "chunk_size", type: "int", default: 512 })
  chunkSize: number;

  /** 块间重叠（token） */
  @Column({ name: "chunk_overlap", type: "int", default: 64 })
  chunkOverlap: number;

  /** 默认返回条数 */
  @Column({ name: "retrieval_top_k", type: "int", default: 5 })
  retrievalTopK: number;

  /** rerank 分数下限 */
  @Column({
    name: "retrieval_min_score",
    type: "double precision",
    default: 0.4,
  })
  retrievalMinScore: number;

  /** 是否启用精排 */
  @Column({ name: "rerank_enabled", type: "boolean", default: true })
  rerankEnabled: boolean;

  /** 整库重建状态：idle / running / done / failed */
  @Column({
    name: "rebuild_status",
    type: "varchar",
    length: 16,
    default: "idle",
  })
  rebuildStatus: "idle" | "running" | "done" | "failed";

  /** 最近一次整库重建时间 */
  @Column({ name: "last_rebuilt_at", type: "timestamp", nullable: true })
  lastRebuiltAt?: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamp" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamp" })
  updatedAt: Date;

  @Column({
    name: "create_by",
    type: "bigint",
    nullable: true,
    transformer: bigintTransformer,
  })
  createBy?: string | null;

  @Column({
    name: "update_by",
    type: "bigint",
    nullable: true,
    transformer: bigintTransformer,
  })
  updateBy?: string | null;

  /** 逻辑删除 */
  @Column({ type: "boolean", default: false })
  deleted: boolean;
}
