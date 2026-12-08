import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { SocialService } from './social.service';
import { AddCommentDto } from './dto/comment.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';

/**
 * 文档互动接口：点赞 / 收藏 / 评论 / 我的收藏
 * 路径与前端 apps/web/src/api/index.ts 对齐
 */
@Controller()
export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  @Post('documents/:id/likes')
  @RequirePermission(PermissionCode.documentList)
  toggleLike(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.socialService.toggleLike(id, user);
  }

  @Post('documents/:id/favorites')
  @RequirePermission(PermissionCode.documentList)
  toggleFavorite(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.socialService.toggleFavorite(id, user);
  }

  @Get('favorites')
  @RequirePermission(PermissionCode.documentList)
  listFavorites(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.socialService.listFavorites(
      user,
      Number(page ?? 1),
      Number(pageSize ?? 20),
    );
  }

  @Get('documents/:id/comments')
  @RequirePermission(PermissionCode.documentList)
  listComments(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.socialService.listComments(id, user);
  }

  @Post('documents/:id/comments')
  @RequirePermission(PermissionCode.documentList)
  addComment(
    @Param('id') id: string,
    @Body() dto: AddCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.socialService.addComment(id, dto, user);
  }

  @Delete('documents/:id/comments/:commentId')
  @RequirePermission(PermissionCode.documentList)
  removeComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.socialService.removeComment(id, commentId, user);
  }
}
