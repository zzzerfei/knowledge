import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** 回答反馈：1 点赞，-1 点踩；点踩可带原因 */
export class FeedbackDto {
  @IsIn([1, -1])
  rating: 1 | -1;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class FeedbackQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, -1])
  rating?: 1 | -1;

  @IsOptional()
  @IsIn(['open', 'triaged', 'dismissed'])
  status?: 'open' | 'triaged' | 'dismissed';

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsString()
  libraryId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class TriageFeedbackDto {
  @IsIn(['open', 'triaged', 'dismissed'])
  status: 'open' | 'triaged' | 'dismissed';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

export class PromoteFeedbackDto {
  @IsBoolean()
  answerable: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  goldDocTitles?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  keyPoints?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  mustNotContain?: string[];
}

export class EvalCaseQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
