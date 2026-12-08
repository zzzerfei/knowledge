import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AiFeedbackService } from './ai-feedback.service';
import {
  EvalCaseQueryDto,
  FeedbackQueryDto,
  PromoteFeedbackDto,
  TriageFeedbackDto,
} from './dto/feedback.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { RoleCode } from '../common/constants/roles';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';

/** 管理端反馈处理与评测用例工作集 */
@Controller('admin')
@Roles(RoleCode.ADMIN, RoleCode.REVIEWER)
export class AdminFeedbackController {
  constructor(private readonly feedback: AiFeedbackService) {}

  @Get('feedback')
  @RequirePermission(PermissionCode.feedbackManage)
  list(@Query() query: FeedbackQueryDto) {
    return this.feedback.page(query);
  }

  @Get('feedback/:id')
  @RequirePermission(PermissionCode.feedbackManage)
  detail(@Param('id') id: string) {
    return this.feedback.detail(id);
  }

  @Patch('feedback/:id')
  @RequirePermission(PermissionCode.feedbackManage)
  triage(
    @Param('id') id: string,
    @Body() dto: TriageFeedbackDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.feedback.triage(id, dto, user.userId);
  }

  @Post('feedback/:id/promote')
  @RequirePermission(PermissionCode.evalManage)
  promote(
    @Param('id') id: string,
    @Body() dto: PromoteFeedbackDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.feedback.promote(id, dto, user.userId);
  }

  @Get('eval-cases')
  @RequirePermission(PermissionCode.evalManage)
  listCases(@Query() query: EvalCaseQueryDto) {
    return this.feedback.pageCases(query.page, query.pageSize);
  }
}
