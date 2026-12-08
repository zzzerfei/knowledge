import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
} from '@nestjs/common';
import { AiFeedbackService } from './ai-feedback.service';
import { FeedbackDto } from './dto/feedback.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';

/** 员工侧回答反馈：只能写自己会话里的 assistant 消息 */
@Controller('ai')
export class AiFeedbackController {
  constructor(private readonly feedback: AiFeedbackService) {}

  @Put('messages/:messageId/feedback')
  @RequirePermission(PermissionCode.search)
  upsert(
    @Param('messageId') messageId: string,
    @Body() dto: FeedbackDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.feedback.upsert(
      user.userId,
      messageId,
      dto.rating,
      dto.reason,
    );
  }

  @Delete('messages/:messageId/feedback')
  @RequirePermission(PermissionCode.search)
  remove(
    @Param('messageId') messageId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.feedback.remove(user.userId, messageId);
  }

  /** 会话内自己的评价，刷新后回填按钮状态 */
  @Get('sessions/:sessionId/feedback')
  @RequirePermission(PermissionCode.search)
  listForSession(
    @Param('sessionId') sessionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.feedback.listForSession(user.userId, sessionId);
  }
}
