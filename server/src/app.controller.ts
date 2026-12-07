import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { Public } from './auth/decorators/public.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  /** 存活探针；依赖健康检查放 Phase 2，避免本地基础设施没起时探针误报。 */
  @Public()
  @Get('health')
  getHealth() {
    return {
      ok: true,
      service: 'knowledge-hub',
      timestamp: new Date().toISOString(),
    };
  }
}
