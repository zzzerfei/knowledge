import { Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

/** 创建知识库 */
export class CreateLibraryDto {
  /** 库名称 */
  @ApiProperty({ example: "研发规范" })
  @IsString()
  @IsNotEmpty()
  name: string;

  /** 描述 */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  /** 所属团队（不传则仅负责人和管理员可读）；兼容旧的单团队字段 */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  teamId?: string;

  /** 关联团队（可多个）；优先于 teamId */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  teamIds?: string[];

  /** 是否全员可读 */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  /** 切分策略 */
  @ApiPropertyOptional({ enum: ["fixed", "heading"] })
  @IsOptional()
  @IsIn(["fixed", "heading"])
  chunkStrategy?: "fixed" | "heading";

  /** 目标块大小（token） */
  @ApiPropertyOptional({ minimum: 64, maximum: 4096 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(4096)
  chunkSize?: number;

  /** 块间重叠（token） */
  @ApiPropertyOptional({ minimum: 0, maximum: 1024 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1024)
  chunkOverlap?: number;

  /** 默认返回条数 */
  @ApiPropertyOptional({ minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  retrievalTopK?: number;

  /** rerank 分数下限 */
  @ApiPropertyOptional({ minimum: 0, maximum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  retrievalMinScore?: number;

  /** 是否启用精排 */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  rerankEnabled?: boolean;
}

/** 更新知识库（字段均可选） */
export class UpdateLibraryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  teamId?: string | null;

  /** 关联团队（可多个）；传空数组表示清空 */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  teamIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @ApiPropertyOptional({ enum: ["fixed", "heading"] })
  @IsOptional()
  @IsIn(["fixed", "heading"])
  chunkStrategy?: "fixed" | "heading";

  @ApiPropertyOptional({ minimum: 64, maximum: 4096 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(4096)
  chunkSize?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1024 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1024)
  chunkOverlap?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  retrievalTopK?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  retrievalMinScore?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  rerankEnabled?: boolean;
}

/** 库检索范围：不传 libraryId 表示全部可读库 */
export class LibraryScopeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  libraryId?: string;
}

/** 库列表 / 详情返回结构 */
export class LibraryItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  ownerId?: string | null;

  @ApiPropertyOptional({ type: [String] })
  teamIds?: string[];

  @ApiProperty()
  isPublic: boolean;

  @ApiProperty({ enum: ["fixed", "heading"] })
  chunkStrategy: "fixed" | "heading";

  @ApiProperty()
  chunkSize: number;

  @ApiProperty()
  chunkOverlap: number;

  @ApiProperty()
  retrievalTopK: number;

  @ApiProperty()
  retrievalMinScore: number;

  @ApiProperty()
  rerankEnabled: boolean;

  @ApiProperty()
  rebuildStatus: string;

  @ApiPropertyOptional({ nullable: true })
  lastRebuiltAt?: string | null;

  @ApiProperty()
  documentCount: number;

  @ApiProperty()
  canManage: boolean;

  @ApiPropertyOptional()
  createdAt?: string;

  @ApiPropertyOptional()
  updatedAt?: string;
}
