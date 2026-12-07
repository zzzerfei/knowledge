# 项目指南

> AI 开工前先读 `.agents/skills/project-guide/SKILL.md`（或调用 `project-guide` skill）；
> 这份 docs 版本给人看。深度的模块说明在 [project-walkthrough.md](project-walkthrough.md)；
> 当前改造计划在 [specs/2026-12-07-ai-friendly-refactor.md](specs/2026-12-07-ai-friendly-refactor.md)；
> 设计评审稿在 [specs/2026-12-08-ai-friendly-design.md](specs/2026-12-08-ai-friendly-design.md)；
> 评测与运行手册在 [EVAL.md](EVAL.md) / [RUNBOOK.md](RUNBOOK.md)。

## 是什么

面向团队内部的知识库：文档上传/解析/审核发布 → 分块/向量化/ES 索引/Neo4j 图谱 →
混合检索 + 精排 → Agentic RAG 引用问答 → 评测与可观测。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 + Vite + Ant Design 6 + React Router |
| 后端 | NestJS 11 + TypeORM + Mongoose |
| 元数据 | PostgreSQL（用户/角色/文档/任务/会话） |
| 正文 | MongoDB（长正文） |
| 检索 | Elasticsearch 8 + IK（BM25 + dense_vector） |
| 图谱 | Neo4j |
| 队列 | RabbitMQ（发布后三路索引） |
| 缓存 | Redis |
| 对象存储 | RustFS（S3 兼容） |
| 模型 | DeepSeek 对话 / 通义 embedding / rerank（OpenAI 兼容） |

## 目录

```text
client/src/
  pages/        # 13 个业务页 + admin/6 个管理页
  components/   # ForceGraph、FileTypeIcon、BrandLogo 等
  api/          # 所有请求集中在这里
server/src/
  auth/ user/ team/          # JWT + 角色 + 权限码
  document/                  # 文档 CRUD / 审核 / 解析
  pipeline/                  # 分块、embedding、ES 索引、图谱抽取
  ai/                        # 混合检索、Agentic RAG、记忆、评测
  search/ mq/ graph/ storage/ redis/ observability/
server/scripts/              # seed 文档、语料、reindex
server/init-scripts/         # PostgreSQL 建表与预置数据
server/docker-compose.yml    # 本地基础设施
```

## 设计文档

- [AI 友好设计（作品集版）](specs/2026-12-08-ai-friendly-design.md)
- [ADR 0001–0007](adr/)：保留栈、OpenAPI、索引 alias、MQ 可靠、评测门禁、MCP 延后
- [评测指南](EVAL.md) / [运行手册](RUNBOOK.md)

## 命令

```bash
# 基础设施（Postgres/Mongo/Redis/RabbitMQ/ES/RustFS/Neo4j）
cd server && cp .env.example .env && docker compose up -d

# 后端
pnpm --dir server install
pnpm --dir server start:dev        # :3000
pnpm --dir server test             # Jest，rootDir=src；当前 2 个 .spec.ts / 44 tests
pnpm --dir server test:e2e
pnpm --dir server eval:rag         # 端到端实验
pnpm --dir server eval:retrieval   # 检索消融
pnpm --dir server eval:ci          # 回归门禁（需真实 Postgres / ES / 模型 Key）

# 前端
pnpm --dir client install
pnpm --dir client dev              # :5173，/api 代理到 3000
pnpm --dir client build

# 根目录快捷脚本
pnpm test:server
pnpm eval:retrieval
pnpm eval:ci
```

## 分层

**后端**：controller → service → repository。

- `controller` 只做 HTTP：路由、Guard、状态码、DTO 入口。
- `service` 写业务规则；**不 import HTTP 类型**（Request/Response/状态码）。
- `repository` 是唯一访问数据库的地方；不把数据库行直接丢给 controller。
- DTO 用 class-validator；新接口优先补 Swagger 注解。
- 表结构变更走 TypeORM migration，不依赖 `synchronize`。

**前端**：页面 / 组件 / `client/src/api/` 请求层。请求集中在 `client/src/api/`，不要在页面里散落 fetch。

## 数据与管线

一条发布链路：

1. 文档元数据写 PostgreSQL，正文写 MongoDB，原文件写 RustFS。
2. 审核通过 → 发 RabbitMQ 三类消息：
   - `rag.reindex.exchange`：分块 + embedding → ES `kh_chunk`
   - `search.index.exchange`：文档级关键词索引 → ES `kh_document`
   - `kg.graph.exchange`：实体关系抽取 → Neo4j
3. 检索：BM25 + 向量并行召回 → RRF 融合 → rerank → 阈值 → 引用/拒答。

关键代码索引在 [README.md](../README.md) 的「核心代码索引」；更细的“为什么”在
[project-walkthrough.md](project-walkthrough.md)。

## 测试现状与目标

现状：`server/src` 下有 2 个 `.spec.ts`（44 个测试通过）；
`server/test/app.e2e-spec.ts` 仍是默认骨架；前端没有测试。
`eval:retrieval` / `eval:ci` 脚本已接入并通过类型检查；真实运行需要基础设施和模型 Key。
评测是独立的质量门禁，不是单测。

目标（按改造计划逐周补）：

1. **纯函数/服务层**：`document-access`、`retrieval-metrics`、`HybridRetrievalService` 的
   排序/过滤/去重；用 fake repository/ES 端口。
2. **API 契约**：Supertest + 真实 Nest 应用；覆盖 MCP server、检索、问答、权限。
3. **E2E**：Playwright 一条主链路（登录 → 上传 → 发布 → 搜索 → 问答 → 引用）。
4. **评测门禁**：沿用 `eval:ci`；改检索/分块/模型必须跑。

原则：外部模型和 MinerU 在测试里 fake；真实调用只进 nightly eval。

## 已知坑

- 只有 2 个真实 spec；没有 API 契约测试 / E2E / OpenAPI；改代码前先补接缝，不要裸改。
- MQ 消费失败无重试/DLQ；索引任务会丢，靠重建脚本补偿。
- 权限计算无缓存；每次鉴权多次查询。
- refresh token 无状态，改密/封禁后旧 token 仍有效。
- 前端 `types.ts` 手写，未从 OpenAPI 生成，存在漂移。
- MinerU 外部依赖；未配置 Token 时 PDF/Office 不可用。
- `ai-stream.service.ts`（1080 行）、`graph-build.service.ts`（1162 行）等大文件；
  改之前先拆职责，不要继续加分支。
- Phase 1 已恢复绿色：`tsc` 0、44 个测试、client 构建通过；163 个未跟踪文件已分批提交。
- 新模块（library / observability / telemetry / social 等）仍可能没注册到 `AppModule`
  或没有对应表；改动前先确认依赖是否接完。
- baseline 仍是旧 git SHA 的结果；Phase 2/3 需要重跑并更新 [EVAL.md](EVAL.md)。
- `run-eval-ci.ts` 已修；评测命令以 [EVAL.md](EVAL.md) 的状态表为准。

## 加一个接口的顺序

1. DTO / 契约（class-validator，补 Swagger）。
2. 表结构变更 → TypeORM migration。
3. repository：查询 + 返回领域对象。
4. service：业务规则 + 权限。
5. controller：路由、Guard、状态码。
6. 测试：service 单测 + Supertest 契约 + 必要时 E2E。
7. 更新 `docs/project-guide.md` / ADR（如果规范变了）。
