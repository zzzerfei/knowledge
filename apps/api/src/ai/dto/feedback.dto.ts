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
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** 回答反馈：1 点赞，-1 点踩；点踩可带原因 */
export class FeedbackDto {
  @ApiProperty({ enum: [1, -1], description: '1 点赞，-1 点踩' })
  @IsIn([1, -1])
  rating: 1 | -1;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class FeedbackQueryDto {
  @ApiPropertyOptional({ enum: [1, -1] })
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, -1])
  rating?: 1 | -1;

  @ApiPropertyOptional({ enum: ['open', 'triaged', 'dismissed'] })
  @IsOptional()
  @IsIn(['open', 'triaged', 'dismissed'])
  status?: 'open' | 'triaged' | 'dismissed';

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  libraryId?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class TriageFeedbackDto {
  @ApiProperty({ enum: ['open', 'triaged', 'dismissed'] })
  @IsIn(['open', 'triaged', 'dismissed'])
  status: 'open' | 'triaged' | 'dismissed';

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

export class PromoteFeedbackDto {
  @ApiProperty()
  @IsBoolean()
  answerable: boolean;

  @ApiPropertyOptional({ type: [String], maxItems: 20 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  goldDocTitles?: string[];

  @ApiPropertyOptional({ type: [String], maxItems: 20 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  keyPoints?: string[];

  @ApiPropertyOptional({ type: [String], maxItems: 20 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  mustNotContain?: string[];
}

export class EvalCaseQueryDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class FeedbackUserDto {
  @ApiProperty()
  username: string;

  @ApiProperty()
  realName: string;
}

/** 管理端反馈列表项 */
export class AdminFeedbackItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  messageId: string;

  @ApiProperty()
  sessionId: string;

  @ApiPropertyOptional({ nullable: true })
  traceId: string | null;

  @ApiProperty({ enum: [1, -1] })
  rating: 1 | -1;

  @ApiPropertyOptional({ nullable: true })
  reason: string | null;

  @ApiProperty({ enum: ['open', 'triaged', 'dismissed'] })
  status: 'open' | 'triaged' | 'dismissed';

  @ApiPropertyOptional({ nullable: true })
  adminNote: string | null;

  @ApiPropertyOptional({ nullable: true })
  handledBy: string | null;

  @ApiPropertyOptional({ nullable: true })
  handledByName: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  handledAt: string | null;

  @ApiPropertyOptional({ nullable: true })
  promotedCaseId: string | null;

  @ApiPropertyOptional({ nullable: true })
  question: string | null;

  @ApiProperty({ type: FeedbackUserDto })
  user: FeedbackUserDto;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

export class AdminFeedbackPageDto {
  @ApiProperty({ type: [AdminFeedbackItemDto] })
  items: AdminFeedbackItemDto[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;
}

/** 管理端反馈详情 */
export class AdminFeedbackDetailDto extends AdminFeedbackItemDto {
  @ApiPropertyOptional({ nullable: true })
  answer: string | null;

  @ApiPropertyOptional({ type: [Object], nullable: true })
  sources: unknown[] | null;
}

/** 反馈提升后的评测用例 */
export class EvalCaseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  feedbackId: string;

  @ApiProperty()
  messageId: string;

  @ApiProperty()
  question: string;

  @ApiProperty()
  answer: string;

  @ApiProperty()
  answerable: boolean;

  @ApiProperty({ type: [String] })
  goldDocTitles: string[];

  @ApiProperty({ type: [String] })
  keyPoints: string[];

  @ApiProperty({ type: [String] })
  mustNotContain: string[];

  @ApiPropertyOptional({ nullable: true })
  exportBatch: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  exportedAt: string | null;

  @ApiPropertyOptional({ nullable: true })
  createdBy: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

export class EvalCasePageDto {
  @ApiProperty({ type: [EvalCaseDto] })
  items: EvalCaseDto[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;
}
