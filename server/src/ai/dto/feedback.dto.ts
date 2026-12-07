import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** 回答反馈：1 点赞，-1 点踩；点踩可带原因 */
export class FeedbackDto {
  @IsIn([1, -1])
  rating: 1 | -1;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
