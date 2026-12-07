import { Module } from '@nestjs/common';
import { CategoryModule } from '../category/category.module';
import { SocialController } from './social.controller';
import { SocialService } from './social.service';

/** 互动模块：点赞 / 收藏 / 评论 */
@Module({
  imports: [CategoryModule],
  controllers: [SocialController],
  providers: [SocialService],
  exports: [SocialService],
})
export class SocialModule {}
