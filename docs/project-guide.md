# 项目指南

> AI 开工前先读 `.agents/skills/project-guide/SKILL.md`（或调用 `project-guide` skill）；
> 这份 docs 版本给人看。**当前设计以
> [specs/2026-12-07-internal-kb-ai-friendly-v2.md](specs/2026-12-07-internal-kb-ai-friendly-v2.md) 为准**；
> 深度的模块说明在 [project-walkthrough.md](project-walkthrough.md)；
> 旧改造计划 [specs/2026-12-07-ai-friendly-refactor.md](specs/2026-12-07-ai-friendly-refactor.md)
> 与作品集版设计 [specs/2026-12-08-ai-friendly-design.md](specs/2026-12-08-ai-friendly-design.md)
> 保留作历史；评测与运行手册在 [EVAL.md](EVAL.md) / [RUNBOOK.md](RUNBOOK.md)。

## 是什么

面向团队内部的知识库：文档上传/解析/审核发布 → 分块/向量化/ES 索引/Neo4j 图谱 →
混合检索 + 精排 → Agentic RAG 引用问答 → 反馈 → 评测与可观测。

当前阶段：阶段 A 批次 1/2/3 已提交；阶段 B 批次 4（monorepo 1a）、5（shared / OpenAPI /
CI）、6a（ES 索引 alias / 重建 / 回滚）、6b（MQ 幂等 / 重试 / DLQ）、6c（TypeORM
migration）、6d（数据清理 / baseline / 反馈数据集）、6e（单机 Docker + 补 BOT）
已提交；7a-1（init SQL 拆分）、面试就绪修复（demo-clean / canary 同义扩展）已落地；
BOT-1…10 全部通过本机真实栈（`pnpm test:e2e:bot`，10 tests）。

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
apps/web/src/
  pages/        # 13 个业务页 + admin/6 个管理页
  components/   # ForceGraph、FileTypeIcon、BrandLogo 等
  api/          # 所有请求集中在这里
apps/api/src/
  auth/ user/ team/          # JWT + 角色 + 权限码
  document/                  # 文档 CRUD / 审核 / 解析
  pipeline/                  # 分块、embedding、ES 索引、图谱抽取
  ai/                        # 混合检索、Agentic RAG、记忆、评测
  search/ mq/ graph/ storage/ redis/ observability/
apps/api/scripts/              # seed 文档、语料、reindex、ES alias 迁移、DLQ 重放
apps/api/init-scripts/         # PostgreSQL 建表与预置数据
apps/api/migrations/           # 存量 SQL，由 TypeORM migration 执行
apps/api/src/database/         # DataSource、实体清单、TypeORM migration 类
apps/api/docker-compose.yml    # 基础设施 + 可选 app profile
apps/api/Dockerfile            # API 生产镜像
apps/web/Dockerfile            # Web 静态镜像（nginx）
apps/web/nginx.conf            # /api 反代 + SSE
packages/shared/src/           # 生成 API 类型 + 跨端角色/权限/状态常量
scripts/                       # CI 辅助（500 行门禁等）
.github/workflows/             # GitHub Actions
```

## 设计文档

- [内部团队知识库 A/B 两阶段（当前）](specs/2026-12-07-internal-kb-ai-friendly-v2.md)
- [AI 友好设计（作品集版，部分目标已被取代）](specs/2026-12-08-ai-friendly-design.md)
- [ADR 0001–0007](adr/)：保留栈、OpenAPI、索引 alias、MQ 可靠、评测门禁、MCP 延后
- [评测指南](EVAL.md) / [运行手册](RUNBOOK.md)

## 命令

```bash
# 根目录：安装 workspace 依赖
pnpm install

# 基础设施（Postgres/Mongo/Redis/RabbitMQ/ES/RustFS/Neo4j）
cd apps/api && cp .env.example .env && docker compose up -d
# 或从根目录：pnpm infra:up / pnpm infra:down

# 后端
pnpm dev:api                         # :3000；等价 pnpm --dir apps/api start:dev
pnpm --dir apps/api test             # Jest，rootDir=src；当前 14 个 .spec.ts / 118 tests
pnpm --dir apps/api test:e2e         # 当前 7 suites / 38 tests（含阶段 A API 契约）
pnpm --dir apps/api eval:rag         # 端到端实验
pnpm --dir apps/api eval:retrieval   # 检索消融
pnpm --dir apps/api eval:ci          # 回归门禁（需真实 Postgres / ES / 模型 Key）
pnpm --dir apps/api es:aliases:migrate  # 旧 concrete ES 索引 → v0/v1 + alias；先停 API
pnpm --dir apps/api dlq:replay -- --queue=all  # 重放 DLQ；queue 可 all/rag/search/kg
pnpm --dir apps/api migration:show   # 查看已执行 / 待执行 migration
pnpm --dir apps/api migration:run    # 执行 migration（新环境 + 旧环境升级）
pnpm --dir apps/api migration:revert # 回滚最后一个；基线会清空业务表，仅测试库
pnpm --dir apps/api migration:test   # 临时空库跑 run / revert / 重跑，需要本地 PG
pnpm --dir apps/api eval:clean       # 清 BOT / 演示数据；默认 dry-run，加 --apply 执行
pnpm eval:cases:export               # 反馈用例导出为版本化 JSON

# 前端
pnpm dev:web                         # :5173；等价 pnpm --dir apps/web dev
pnpm --dir apps/web build

# 根目录快捷脚本
pnpm typecheck                       # 两端 tsc
pnpm build                           # 两端构建
pnpm lint                            # ESLint（后端 warning 基线）+ oxlint（前端）
pnpm openapi:generate                # 生成 packages/shared/openapi.json + api-types.d.ts
pnpm openapi:check                   # 生成后 git diff，CI 用
pnpm check:file-size                 # 只检查新增 / 修改代码文件是否超 500 行
pnpm check:compose                   # 校验 app + infra compose 配置
pnpm docker:up                       # 一键起应用 + 基础设施；Web :8080
pnpm docker:down
pnpm verify                              # 本地跑与 CI 相同的验证链
pnpm test:server
pnpm test:e2e:bot                    # Playwright BOT；需要本地基础设施 + apps/api + apps/web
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

**前端**：页面 / 组件 / `apps/web/src/api/` 请求层。请求集中在 `apps/web/src/api/`，不要在页面里散落 fetch。

## 数据与管线

一条发布链路：

1. 文档元数据写 PostgreSQL，正文写 MongoDB，原文件写 RustFS。
2. 审核通过 → 发 RabbitMQ 三类消息：
   - `rag.reindex.exchange`：分块 + embedding → ES 别名 `kh_chunk`（实际写 `kh_chunk_vN`）
   - `search.index.exchange`：文档级关键词索引 → ES 别名 `kh_document`（`kh_document_vN`）
   - `kg.graph.exchange`：实体关系抽取 → Neo4j
3. 检索：BM25 + 向量并行召回 → RRF 融合 → rerank → 阈值 → 引用/拒答。

MQ 消息带 `messageId`；消费者用 Redis 幂等，失败指数退避重试 3 次，仍失败进
`*.dlq`，用 `dlq:replay` 重放。发布时 MQ 不可用只记日志，靠重建脚本补偿。

关键代码索引在 [README.md](../README.md) 的「核心代码索引」；更细的“为什么”在
[project-walkthrough.md](project-walkthrough.md)。

## 测试现状与目标

现状：`apps/api/src` 下有 14 个 `.spec.ts`（118 个测试通过），覆盖库可见性、LibraryService、
反馈映射/服务、健康检查、shared 常量、检索指标、`document-access`、ES 索引 alias
生命周期和 MQ 幂等 / 重试 / DLQ；`apps/api/test` 有 7 个 e2e（38 个测试，含阶段 A 库 /
反馈 / 健康 / 观测 / OpenAPI / CI 契约）；前端没有组件测试，client 构建通过。
`eval:retrieval` / `eval:ci` / `eval:cases:export` / `eval:clean` 脚本已接入并通过类型检查；
真实运行需要基础设施和模型 Key。
评测是独立的质量门禁，不是单测。

目标（按 A/B 两阶段推进）：

1. **纯函数/服务层**：反馈到评测用例的映射已补；继续补 `HybridRetrievalService` 的排序/过滤/去重。
2. **API 契约**：阶段 A 已覆盖库、文档 `libraryId`、搜索、图谱权限、员工反馈、管理端处理 / 提升 /
   用例列表；批次 5 已接入 `/openapi.json` / `/docs` 与 `packages/shared` 生成类型。
3. **E2E/BOT**：Playwright 主链路（登录 → 库 → 上传 → 发布 → 搜索 → 问答 → 引用 → 反馈）；
   BOT-1…10 全部通过本机真实栈。
4. **评测门禁**：沿用 `eval:ci`；改检索/分块/模型必须跑；阶段 B 重跑 baseline。

原则：外部模型和 MinerU 在测试里 fake；真实调用只进 nightly eval。

## 已知坑

- 已有阶段 A 的库可见性、反馈闭环、健康检查纯函数 / service / API 契约测试；
  BOT-1…10 全部通过本机真实栈（`pnpm test:e2e:bot`，10 tests）；OpenAPI 已接入，
  但旧 `types.ts` 仍需逐步迁到生成类型。
- ES 读写只走别名 `kh_chunk` / `kh_document`；重建写 `_vN` 并原子切别名，不要直接写
  固定索引名。暂存旧 concrete 索引先跑 `pnpm --dir apps/api es:aliases:migrate`。
- 重建锁是单实例内存锁；多实例部署要换 Redis 分布式锁。重建窗口内的新发布不会进
  新版本，需要重建后补索引。
- MQ 已有 `messageId` 幂等、3 次重试和 DLQ；重放用 `dlq:replay`。DLQ 是显式投递，
  没配 broker DLX；发布时 MQ 不可用仍靠重建脚本补偿。
- migration 基线执行 `01-schema.sql` + `02-bootstrap.sql`，不执行 `99-dev-seed.sql`；
  新环境没有 demo 账号。新表 / 字段要同时改 `01-schema.sql`（DDL）/ `02-bootstrap.sql`
  （参考数据）和新增 migration；`99-dev-seed.sql` 只放本地演示数据。回滚基线会清空
  业务表，只在空库 / 测试库执行。
- 权限计算无缓存；每次鉴权多次查询。
- refresh token 无状态，改密/封禁后旧 token 仍有效。
- 前端 `types.ts` 仍是手写存量；新增 / 修改接口优先用 `@knowledge-hub/shared` 生成类型。
- MinerU 外部依赖；未配置 Token 时 PDF/Office 不可用。
- `ai-stream.service.ts`（1080 行）、`graph-build.service.ts`（1162 行）等大文件；
  改之前先拆职责，不要继续加分支。
- 阶段 A 批次 1/2/3 已提交；阶段 B 批次 4 / 5 / 6a / 6b / 6c / 6d / 6e 已提交：`tsc` 0、
  118 单测、38 e2e、client 构建通过；BOT-1…10 全部通过本机真实栈；`/ready` 实测
  PG / ES / Redis 正常、Neo4j degraded；`/openapi.json` / `/docs` 已可访问；ES 别名已迁移
  并支持重建 / 回滚；MQ 已有幂等 / 重试 / DLQ / 重放；TypeORM migration 已接入并通过空库
  测试；baseline 已更新到 `b8445b9`；单机 Docker 可一键起应用 + 基础设施。
- `library` / `AiFeedbackService` / `HealthModule` / `ObservabilityModule` 已注册到
  `AppModule`；`telemetry` / `social` 等仍可能没注册或没有对应表；改动前先确认依赖是否接完。
- BOT / 演示数据会污染检索评测；生成 baseline 前先跑 `pnpm --dir apps/api eval:clean -- --apply`。
- `run-eval-ci.ts` 已修；评测命令以 [EVAL.md](EVAL.md) 的状态表为准。

## 加一个接口的顺序

1. DTO / 契约（class-validator，补 Swagger）。
2. 表结构变更 → TypeORM migration。
3. repository：查询 + 返回领域对象。
4. service：业务规则 + 权限。
5. controller：路由、Guard、状态码。
6. 测试：service 单测 + Supertest 契约 + 必要时 E2E。
7. 更新 `docs/project-guide.md` / ADR（如果规范变了）。
