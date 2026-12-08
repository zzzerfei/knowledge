import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { Roles } from "../auth/decorators/roles.decorator";
import { RoleCode } from "../common/constants/roles";
import {
  ObservabilityService,
  type ReindexStage,
} from "./observability.service";

@Controller("admin/observability")
@Roles(RoleCode.ADMIN)
export class ObservabilityController {
  constructor(private readonly service: ObservabilityService) {}

  /** 系统状态总览：服务健康、文档分布、索引覆盖、队列积压、管线与 AI 摘要 */
  @Get("overview")
  getOverview() {
    return this.service.getOverview();
  }

  /** 库维度统计：文档数 / chunk 数是否一致，重建状态 */
  @Get("libraries")
  getLibraryStats() {
    return this.service.getLibraryStats();
  }

  /** 管线任务明细；默认查失败，供页面上定位与重建 */
  @Get("tasks")
  listTasks(
    @Query("status") status?: string,
    @Query("stage") stage?: string,
    @Query("limit") limit?: string,
  ) {
    return this.service.listTasks({
      status,
      stage,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /** 最近一次问答的阶段耗时与 token */
  @Get("last-trace")
  getLastTrace() {
    return this.service.getLastTrace();
  }

  /** 指定 trace 的完整明细：问题、回答、命中与阶段耗时 */
  @Get("trace/:traceId")
  getTrace(@Param("traceId") traceId: string) {
    return this.service.getTrace(traceId);
  }

  /** 近 N 天问答质量聚合 */
  @Get("quality")
  getQuality(@Query("days") days?: string) {
    return this.service.getQuality(days ? Number(days) : 7);
  }

  /** 近 N 天无命中清单 */
  @Get("gaps")
  getGaps(@Query("days") days?: string) {
    return this.service.getGaps(days ? Number(days) : 7);
  }

  /** 近 N 天 AI 调用趋势 */
  @Get("ai-trend")
  getAiTrend(@Query("days") days?: string) {
    return this.service.getAiTrend(days ? Number(days) : 7);
  }

  /** 重建索引：唯一的写操作，仅管理员可用，异步执行 */
  @Post("reindex")
  reindex(@Body() body: { documentIds?: string[]; stage?: ReindexStage }) {
    return this.service.reindex(body?.documentIds ?? [], body?.stage ?? "all");
  }

  /** 别名回滚：新版本索引有问题时切回上一版本 */
  @Post("aliases/rollback")
  rollbackAliases(@Body() body: { target?: "chunk" | "document" | "both" }) {
    return this.service.rollbackAliases(body?.target ?? "both");
  }
}
