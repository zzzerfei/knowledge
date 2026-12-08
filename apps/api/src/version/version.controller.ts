import { Controller, Get, Param, Post } from '@nestjs/common';
import { VersionService } from './version.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';

/** 文档版本接口 */
@Controller('documents/:id/versions')
export class VersionController {
  constructor(private readonly versionService: VersionService) {}

  @Get()
  @RequirePermission(PermissionCode.documentList)
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.versionService.list(id, user);
  }

  @Post(':versionId/restore')
  @RequirePermission(PermissionCode.documentEdit)
  restore(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.versionService.restore(id, versionId, user);
  }
}
