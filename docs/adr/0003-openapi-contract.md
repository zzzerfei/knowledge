# ADR-0003：OpenAPI 作为前后端契约的单一真源

- 状态：已接受
- 日期：2026-12-08
- 相关：[设计 spec](../specs/2026-12-08-ai-friendly-design.md)

## 背景

前端 `apps/web/src/types.ts` 是手写类型；后端接口一改，类型不会报错，页面到运行时才炸。
这是 AI 改代码最容易踩的坑：它能编译、能过 lint，但契约已经漂移。

## 决策

- DTO 继续用 class-validator；在 DTO / controller 上补 `@nestjs/swagger` 注解。
- 暴露 `GET /openapi.json`（OpenAPI 3.x，以 SwaggerModule 实际输出为准）和 `/docs` 交互式控制台。
- 用 `openapi-typescript` 生成 `apps/web/src/api-types.ts`；`apps/web/src/api/` 基于生成类型。
- CI 检查：重新生成后与仓库内文件无 diff。
- MCP 工具参数用 Zod / JSON Schema 描述，但业务逻辑复用同一 service，不在 MCP 层重写检索。

## 后果

- 正面：接口形状只有一个真源；前端类型不再漂移；API 契约测试有依据。
- 负面：Swagger 注解会增加 DTO 噪音；生成步骤需要进脚本和 CI。
- 负面：老接口没有注解时不会自动完整，需要逐步补。

## 备选

- **Zod-first（nestjs-zod）**：更接近模板，但现有 DTO 全是 class-validator，迁移面大。
- **tRPC**：类型安全，但会绑定前后端框架，且与现有 Nest 控制器不兼容。
- **继续手写类型**：现状，拒绝；已经证明会漂移。
