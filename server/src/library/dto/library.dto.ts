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

/** 创建知识库 */
export class CreateLibraryDto {
  /** 库名称 */
  @IsString()
  @IsNotEmpty()
  name: string;

  /** 描述 */
  @IsOptional()
  @IsString()
  description?: string;

  /** 所属团队（不传则仅负责人和管理员可读）；兼容旧的单团队字段 */
  @IsOptional()
  @IsString()
  teamId?: string;

  /** 关联团队（可多个）；优先于 teamId */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  teamIds?: string[];

  /** 是否全员可读 */
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  /** 切分策略 */
  @IsOptional()
  @IsIn(["fixed", "heading"])
  chunkStrategy?: "fixed" | "heading";

  /** 目标块大小（token） */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(4096)
  chunkSize?: number;

  /** 块间重叠（token） */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1024)
  chunkOverlap?: number;

  /** 默认返回条数 */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  retrievalTopK?: number;

  /** rerank 分数下限 */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  retrievalMinScore?: number;

  /** 是否启用精排 */
  @IsOptional()
  @IsBoolean()
  rerankEnabled?: boolean;
}

/** 更新知识库（字段均可选） */
export class UpdateLibraryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  teamId?: string | null;

  /** 关联团队（可多个）；传空数组表示清空 */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  teamIds?: string[];

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @IsOptional()
  @IsIn(["fixed", "heading"])
  chunkStrategy?: "fixed" | "heading";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(64)
  @Max(4096)
  chunkSize?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1024)
  chunkOverlap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  retrievalTopK?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  retrievalMinScore?: number;

  @IsOptional()
  @IsBoolean()
  rerankEnabled?: boolean;
}

/** 库检索范围：不传 libraryId 表示全部可读库 */
export class LibraryScopeDto {
  @IsOptional()
  @IsString()
  libraryId?: string;
}
