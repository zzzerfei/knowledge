import { Module } from '@nestjs/common';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';

/** 通知模块：站内消息与管理员广播 */
@Module({
  controllers: [NotificationController],
  providers: [NotificationService],
})
export class NotificationModule {}
