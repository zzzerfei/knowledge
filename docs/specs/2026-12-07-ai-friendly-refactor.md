# AI 友好改造 + MCP 网关/Agent 集成（3 周）

- 状态：历史计划；执行以 [2026-12-08 设计](2026-12-08-ai-friendly-design.md) 为准。
  文中 `stash@{0}` 已不存在，相关改动已落到工作区。
- 分支：`feature/ai-friendly-refactor`（从 `develop` 切出；`develop` 从 `main`）
- 目标：旧知识库增量改造，不重写 UI/栈；补测试接缝、契约、迁移、入口文档；
  接 MCP 网关做有界 Agent；用评测和证据支撑简历。
- 相关：[项目指南](../project-guide.md) · [ADR-0001](../adr/0001-ai-friendly-refactor.md) · [旧项目 walkthrough](../project-walkthrough.md)

## 现状与约束

- 旧知识库：NestJS + TypeORM + Mongoose + ES/Neo4j/RabbitMQ/Redis；React 19 + AntD。
- 已有：文档生命周期、混合检索、Agentic RAG、图谱、评测脚本、完整 UI。
- 缺口：没有真实单测/集成测试、没有 TypeORM migration 流程、没有 OpenAPI、
  大文件（`ai-stream.service.ts` 1080 行）、MQ 无重试/DLQ。
- `stash@{0}` 有 92 个 tracked 代码改动（+6539/−2884），是待复用的优化资产；
  **不要 drop**。Week 2 先看 diff，再决定哪些重新应用。
- stage 网关已可用：`https://mgw-stage.121-89-95-174.sslip.io/`
  - `/healthz` 200，`/docs` 200，`/mcp` 401（Bearer 挑战正常）。
  - 需要 stage 的 API Key（服务账号 + 最小 toolRole），放进本地 `.env`，不要提交。
- 网关上游注册目前只有 `name/url/sensitivity`，运行时只发 `content-type`；
  **KB 作为网关上游**需要扩展网关或内网无鉴权，放到 Week 3 之后，不阻塞 Week 1。

## 非目标

- 不重写 UI、不换 React/TanStack/Workers。
- 不做多 Agent、不做用户级/终端用户级 ACL。
- 不先做“网关 → KB”上游；先做“KB → 网关”客户端。
- 不在本次补齐全平台测试；只覆盖接缝涉及的模块。

## Week 1：AI 友好接缝 + 网关客户端

### 1.1 入口文档（已完成）

- `AGENTS.md` / `CLAUDE.md`（逐字相同）
- `CONTEXT.md`
- `docs/project-guide.md`
- `docs/adr/0001-ai-friendly-refactor.md`

### 1.2 第一批测试接缝

- `apps/api/src/document/document-access.spec.ts`：可见性条件构造（纯函数）。
- `apps/api/src/ai/eval/retrieval-metrics.spec.ts`：Recall/MRR/nDCG/去重/分位数。
- `apps/api/src/ai/hybrid-retrieval.service.spec.ts`：用 fake ES/rerank 端口测
  双路召回、RRF、文档去重、阈值；不连真实 ES。
- 跑通 `pnpm --dir apps/api test`，让 `apps/api/src` 下第一次有真实 `.spec.ts`。

### 1.3 契约与迁移

- 给要动的接口补 Swagger 注解；至少覆盖 MCP server、检索、问答、权限。
- 加 TypeORM migration 配置：把现有 `init-scripts` 的表结构基线成第一版 migration；
  新表/新字段走 migration，不再依赖 `synchronize`。
- 不动旧 UI；`client build` 保持通过。

### 1.4 网关客户端

- 在 `apps/api/src/ai/tools/` 下加 `gateway-tool.client.ts`：
  - 用 MCP Streamable HTTP 连 stage `/mcp`，Bearer `MGW_API_KEY`；
  - `initialize` → `tools/list` → `tools/call`；
  - 支持超时、错误归一化、`trace_id`。
- 本地 `.env` 增加 `MGW_BASE_URL` / `MGW_API_KEY`（`.env.example` 只写占位）。
- 验收：用 stage Key 真实调一次 `tools/list` + 一个只读 mock 工具，审计里能看到。
- 不把网关工具直接塞进主 Agent；先做独立客户端和一条脚本/测试。

## Week 2：检索优化 + 工具映射

### 2.1 先看 stash，再优化

- `git stash show -p stash@{0} -- apps/api/src/ai apps/api/src/pipeline apps/api/src/document`
  看已有优化；**挑可复用的，不整包 pop**。
- 每次只改一个变量：分块策略 / RRF k / topK / rerank 阈值 / query rewrite；
  跑 `eval:retrieval`，记录 `docs/EVAL.md`。
- 优先：标题感知分块、父子块/邻接扩展、RRF/rerank 参数、grader/拒答。
- 产出：`docs/EVAL.md`（金标、指标、baseline、失败样例）。

### 2.2 网关工具映射进 Agent

- 把 `GatewayToolClient` 的 `tools/list` 映射成 AI SDK tool；
- `AGENT_TOOL_MODE=local|gateway` 开关；默认 local；
- allowlist（只放开要用的工具）；递归保护（不调 `ask_knowledge`）；
- 网关不可用 → 回退固定管线 + `degraded`；
- `trace_id` 参数 + 可选 `gateway_request_id`。
- 不重写 `ai-stream.service.ts` 的循环；只替换工具来源。

## Week 3：Agent 编排 + 证据

- 有界单 Agent：最多 6 步 / 2 检索 / 2 读文档 / 1 联网 / 20 秒；
- 停止条件：grader + 最大步数；证据不足拒答；
- 过程 trace：`agent_steps`，与网关审计用 `trace_id` 对上；
- 测试：工具策略、步数、降级、递归保护；
- 证据：README、`docs/EVAL.md`、面试文档、3 分钟视频；
- **简历一致性**：代码是 React 19 + AntD，简历写 Vue3 必须改成 React。

## 验收

- `pnpm --dir apps/api test` 有真实 spec 且通过。
- `pnpm --dir apps/api eval:retrieval` / `eval:ci` 可复现 baseline。
- `pnpm --dir apps/web build` 通过。
- 用 stage Key 真实调通 `/mcp` 的 `tools/list` + 一个只读工具。
- KB Agent 在 `AGENT_TOOL_MODE=gateway` 下可用网关工具，网关挂了能回 `local` + `degraded`。
- README / EVAL / 面试文档 / 视频齐全。

## 待定

1. stage 网关的 Key：谁创建、toolRole 选哪个（建议最小只读）。
2. “网关 → KB”上游：是否扩展网关上游 headers；Week 3 之后再定。
3. `stash@{0}` 里哪些优化要重新应用；Week 2 逐条看，不整包 pop。
