import { IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/** 全文搜索请求 */
export class SearchDocumentsDto {
  @IsString()
  @IsNotEmpty()
  keyword: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number = 10;

  @IsOptional()
  @IsString()
  categoryId?: string;

  /** 只搜某个知识库（仍受当前用户可读库限制） */
  @IsOptional()
  @IsString()
  libraryId?: string;

  @IsOptional()
  @IsString()
  authorId?: string;
}
