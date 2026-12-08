import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { ShareService } from './share.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PermissionCode } from '../common/constants/permissions';
import type { AuthUser } from '../auth/auth-user.interface';

class CreateShareDto {
  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  expireDays?: number;
}

class AccessShareDto {
  @IsOptional()
  @IsString()
  password?: string;
}

/** 文档分享接口（写操作需编辑权限；/shares/:code 为公开接口） */
@Controller()
export class ShareController {
  constructor(private readonly shareService: ShareService) {}

  @Get('documents/:id/shares')
  @RequirePermission(PermissionCode.documentEdit)
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.shareService.list(id, user);
  }

  @Post('documents/:id/shares')
  @RequirePermission(PermissionCode.documentEdit)
  create(
    @Param('id') id: string,
    @Body() dto: CreateShareDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.shareService.create(id, dto, user);
  }

  @Delete('documents/:id/shares/:shareId')
  @RequirePermission(PermissionCode.documentEdit)
  revoke(
    @Param('id') id: string,
    @Param('shareId') shareId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.shareService.revoke(id, shareId, user);
  }

  @Public()
  @Get('shares/:code')
  preview(@Param('code') code: string) {
    return this.shareService.preview(code);
  }

  @Public()
  @Post('shares/:code/access')
  access(@Param('code') code: string, @Body() dto: AccessShareDto) {
    return this.shareService.access(code, dto.password);
  }
}
