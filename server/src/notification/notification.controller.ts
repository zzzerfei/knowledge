import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';
import { NotificationService } from './notification.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { RoleCode } from '../common/constants/roles';
import type { AuthUser } from '../auth/auth-user.interface';

class BroadcastDto {
  @IsString()
  @MaxLength(200)
  title: string;

  @IsString()
  @MaxLength(1000)
  content: string;

  @IsOptional()
  @IsArray()
  userIds?: string[];
}

/** 站内通知接口 */
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.notificationService.list(
      user,
      Number(page ?? 1),
      Number(pageSize ?? 20),
    );
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.notificationService.unreadCount(user);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.notificationService.markAllRead(user);
  }

  @Post('broadcast')
  @Roles(RoleCode.ADMIN)
  broadcast(@Body() dto: BroadcastDto, @CurrentUser() user: AuthUser) {
    return this.notificationService.broadcast(dto, user);
  }

  @Post(':id/read')
  markRead(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notificationService.markRead(id, user);
  }
}
