---
name: project-guide
description: knowledge-hub 的入口文档 —— 项目是什么、技术栈、分层、命令、测试/评测、设计文档和当前阶段。任何与代码相关的任务开工前先读它；流程细节转 ai-native-workflow，测试细节转 tdd。
---

# Knowledge Hub 项目指南

> 这是给 AI 和人的入口。仓库根目录的 `CLAUDE.md` / `AGENTS.md` 规定：
> 任何与代码相关的任务，开工前先读这里。
> 深层架构在 [docs/project-walkthrough.md](../../../docs/project-walkthrough.md)；
> **当前设计以 [docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md](../../../docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md) 为准**；
> 作品集版设计 [2026-12-08](../../../docs/specs/2026-12-08-ai-friendly-design.md) 保留作历史；
> 评测与运行手册在 [docs/EVAL.md](../../../docs/EVAL.md)、[docs/RUNBOOK.md](../../../docs/RUNBOOK.md)。

## 是什么

面向团队内部的知识库：文档上传 → 解析 → 审核发布 → 分块 / 向量化 / ES 索引 / 图谱 →
混合检索 + 精排 → Agentic RAG 引用问答 → 反馈 → 评测与可观测。

当前不是重写，而是**在旧代码上补 AI 友好接缝**：测试、契约、迁移、索引生命周期、评测门禁。
内部知识库主链路只有一条：**上传 → 发布 → 检索 → 问答 → 引用 → 反馈 → 评测 → trace**。

## 当前阶段（重要）

- 分支：`feature/ai-friendly-refactor`。
- **阶段 A 批次 1/2 已提交**：库级可见性 + 多团队关联 + 库级检索过滤 + API 契约测试；
  反馈闭环（员工点赞/点踩、管理端处理、`kh_eval_case`、导出命令、BOT-7）。
- **阶段 A 批次 3 已提交**：`/health` + `/ready`、`ObservabilityModule` /
  `/admin/observability`、反馈到 trace、BOT-10、阶段 A 检索消融记录。
- **阶段 B 批次 4 已提交**：`apps/web` + `apps/api` + `packages/shared` +
  根 workspace / 根脚本；业务零改动。
- **阶段 B 批次 5 已提交**：`/openapi.json` + `/docs`、共享常量 / 生成类型、
  根 lint、GitHub Actions、500 行门禁。
- **阶段 B 批次 6a 已提交**：ES 索引 alias / 版本索引 / 重建 / 回滚、
  `es:aliases:migrate`、系统状态页别名维度、BOT-9。
- **阶段 B 批次 6b 已提交**：MQ `messageId` 幂等、3 次指数退避重试、`*.dlq`、
  `dlq:replay` 重放、状态页 DLQ 积压。
- **阶段 B 批次 6c 已提交**：TypeORM DataSource、基线 + 5 个存量 migration、
  `migration:run / revert / show`、空库 `migration:test`。
- **阶段 B 批次 6d 已提交**：`eval:clean`、新 policy / tech baseline、反馈用例导出、
  BOT-8。
- **阶段 B 批次 6e 已提交**：API / Web Dockerfile、nginx SSE 反代、app compose
  profile、`check:compose`、BOT-3/4/5/6。
- **批次 7a-1 已提交**：init SQL 拆分为 `01-schema` / `02-bootstrap` / `99-dev-seed`；
  migration 基线不创建 demo 账号。面试就绪修复（demo-clean / canary 同义扩展）已落地。
- 验证：`tsc` 0 错误；118 个单测 / 38 个 e2e 通过；client `tsc -b` / Vite 构建通过；
  BOT-1…10 全部通过本机真实栈（`pnpm test:e2e:bot`，10 tests）；根 `pnpm build` 通过。
- `library` / `AiFeedbackService` / `HealthModule` / `ObservabilityModule` 已注册；
  `telemetry` / `social` 等仍可能没注册或没有对应表，改之前先确认依赖接完。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19 + Vite + Ant Design 6 + React Router |
| 后端 | NestJS 11 + TypeORM + Mongoose |
| 元数据 | PostgreSQL |
| 正文 | MongoDB |
| 检索 | Elasticsearch 8 + IK（BM25 + dense_vector） |
| 图谱 | Neo4j（可选分支） |
| 队列 | RabbitMQ |
| 缓存 | Redis |
| 对象存储 | RustFS（S3 兼容） |
| 模型 | DeepSeek / 通义 embedding / rerank（OpenAI 兼容） |

**不要**套 AI-native 模板的 Workers/Hono/D1 运行时。模板借的是流程与文档结构，不是栈。

## 目录

```text
apps/web/src/
  pages/        # 业务页 + admin 管理页
  components/   # 图谱、文件图标、品牌等
  api/          # 所有请求集中在这里
apps/api/src/
  auth/ user/ team/          # JWT + 角色 + 权限码
  document/                  # 文档 CRUD / 审核 / 解析
  pipeline/                  # 分块、embedding、ES 索引、图谱抽取
  ai/                        # 混合检索、Agentic RAG、记忆、prompts、评测
  library/ category/ share/ social/ notification/ version/  # 新模块
  search/ mq/ graph/ storage/ redis/ observability/ telemetry/
apps/api/scripts/              # seed 文档、语料、reindex、ES alias 迁移、DLQ 重放
apps/api/migrations/           # 存量 SQL，由 TypeORM migration 执行
apps/api/src/database/         # DataSource、实体清单、migration 类
apps/api/docker-compose.yml    # 基础设施 + 可选 app profile
apps/api/Dockerfile            # API 生产镜像
apps/web/Dockerfile            # Web 静态镜像（nginx）
apps/web/nginx.conf            # /api 反代 + SSE
docs/                        # 设计 spec、ADR、EVAL、RUNBOOK、walkthrough
```

## 分层与硬约束

**后端**：controller → service → repository。

- `controller` 只做 HTTP：路由、Guard、状态码、DTO 入口。
- `service` 写业务规则；**不 import HTTP 类型**（Request/Response/状态码）。
- `repository` 是唯一访问数据库的地方；不把数据库行直接丢给 controller。
- DTO 用 class-validator；新接口补 Swagger。
- 新表/新字段走 migration；不依赖 TypeORM `synchronize`。`01-schema.sql` /
  `02-bootstrap.sql` 与 migration 必须同步；`99-dev-seed.sql` 只放本地演示数据。
- ES 读写只走别名 `kh_chunk` / `kh_document`，实际版本是 `_vN`；重建写新版本，
  成功后原子切别名，失败保留旧版本。不要直接写固定索引名。
- MQ 消息必须带 `messageId`；消费要保持幂等，失败会自动重试 3 次后进 `*.dlq`。
- 外部模型 / MinerU 在测试里 fake；真实调用只进评测流水线 / nightly。
- 文件尽量 <500 行；大文件先拆职责再加分支。
- 只改本次接缝涉及的模块；不要顺手重构 30k 行平台。

**前端**：页面 / 组件 / `apps/web/src/api/` 请求层。请求集中在 `apps/web/src/api/`，
不要在页面里散落 fetch。

## 命令

```bash
# 根目录：安装 workspace 依赖
pnpm install

# 基础设施
cd apps/api && cp .env.example .env && docker compose up -d
# 或从根目录：pnpm infra:up / pnpm infra:down

# 后端
pnpm dev:api                         # :3000；等价 pnpm --dir apps/api start:dev
pnpm --dir apps/api test             # Jest，当前 14 个 spec / 118 tests
pnpm --dir apps/api test:e2e         # 当前 7 suites / 38 tests（含阶段 A API 契约）
pnpm --dir apps/api eval:rag         # 端到端实验
pnpm --dir apps/api eval:retrieval   # 检索消融
pnpm --dir apps/api eval:ci          # 回归门禁（需基础设施）
pnpm --dir apps/api es:aliases:migrate  # 旧 concrete 索引 → v0/v1 + alias；先停 API
pnpm --dir apps/api dlq:replay -- --queue=all  # 重放 DLQ；queue 可 all/rag/search/kg
pnpm --dir apps/api migration:show   # 查看 migration 状态
pnpm --dir apps/api migration:run    # 执行 migration
pnpm --dir apps/api migration:revert # 回滚最后一个；基线会清空业务表，仅测试库
pnpm --dir apps/api migration:test   # 临时空库跑 run / revert / 重跑
pnpm --dir apps/api eval:clean       # 清 BOT / 演示数据；默认 dry-run
pnpm eval:cases:export               # 反馈用例导出

# 前端
pnpm dev:web                         # :5173；等价 pnpm --dir apps/web dev
pnpm --dir apps/web build

# 根目录快捷脚本
pnpm typecheck                       # 两端 tsc
pnpm build                           # 两端构建
pnpm lint                            # ESLint + oxlint
pnpm openapi:generate                # 生成 shared OpenAPI / API 类型
pnpm openapi:check                   # CI 检查生成 diff
pnpm check:file-size                 # 新增/修改文件 500 行门禁
pnpm check:compose                   # 校验 app + infra compose
pnpm docker:up                       # 一键起应用 + 基础设施；Web :8080
pnpm docker:down
pnpm verify                              # 本地与 CI 同链路
pnpm test:server
pnpm test:e2e:bot                    # Playwright BOT；需要本地基础设施 + apps/api + apps/web
```

## 测试与评测

| 层 | 位置 | 命令 |
| --- | --- | --- |
| ① 纯函数 | `apps/api/src/**/*.spec.ts` | `pnpm --dir apps/api test` |
| ② Service | `apps/api/src/**/*.service.spec.ts`，用 fake 端口 | `pnpm --dir apps/api test` |
| ③ API 契约 | `apps/api/test/*.e2e-spec.ts`（Supertest） | `pnpm --dir apps/api test:e2e` |
| ④ E2E / BOT | Playwright（BOT-1…10 全部通过） | `pnpm test:e2e:bot`（需本地基础设施） |
| ⑤ 契约 / CI | `/openapi.json`、`packages/shared`、GitHub Actions | `pnpm openapi:check` + `pnpm verify` |
| 评测门禁 | `eval:retrieval` / `eval:ci` | 见 [EVAL.md](../../../docs/EVAL.md) |

评测不是单测：单测 fake 外部模型；真实模型只进评测流水线 / nightly。
细节见 [tdd skill](../tdd/SKILL.md)。

## 设计文档

- [内部团队知识库 A/B 两阶段（当前）](../../../docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md)
- [AI 友好设计（作品集版，部分目标已被取代）](../../../docs/specs/2026-12-08-ai-friendly-design.md)
- [ADR 0001–0007](../../../docs/adr/)
- [评测指南](../../../docs/EVAL.md) / [运行手册](../../../docs/RUNBOOK.md)
- [旧改造计划（历史）](../../../docs/specs/2026-12-07-ai-friendly-refactor.md)

## 选流程

| 任务 | 走哪个 skill |
| --- | --- |
| 大需求：改接口契约、跨多模块、要设计选择 | `ai-native-workflow` |
| 小功能：现有组件能拼、无契约变更 | `feature-loop` |
| bug：有复现步骤和预期结果 | `bugfix-loop` |

三条都先读本 skill；测试都走 `tdd`。

## 按任务必读

| 任务 | 必读 |
| --- | --- |
| 前端页面 / 组件 | 本页「分层与硬约束」+ `apps/web/src/api/` |
| 后端接口 / 数据表 / 业务规则 | 本页 + [当前设计 spec](../../../docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md) |
| 写测试 / 改测试 | [tdd skill](../tdd/SKILL.md) |
| 检索 / 分块 / 模型 | [EVAL.md](../../../docs/EVAL.md) |
| 发布 / 排障 / 回滚 | [RUNBOOK.md](../../../docs/RUNBOOK.md) |
| 选流程 | [ai-native-workflow](../ai-native-workflow/SKILL.md) |

## 改完代码后：判断要不要回写文档

命中任一信号就考虑更新文档：

- 加了一层 / 改了分层职责 / 挪了目录；
- 引入或移除依赖，尤其带架构含义的；
- 改了命令（package.json scripts）；
- 踩到上游文档与实际不符的坑；
- 改了表结构、接口契约、跨端共享类型；
- 现有文档因这次改动变得不准确。

**更新文档前先跟用户确认**：写什么、写到哪个文件、为什么值得写。
修正已经写错的内容例外，直接改并说明。

## 当前已知坑

- 前端存量 `types.ts` 仍手写；新增 / 修改接口优先用 `packages/shared` 生成类型。
- MQ 已有 `messageId` 幂等、3 次重试和 DLQ；重放用 `dlq:replay`。DLQ 是显式投递，
  没配 broker DLX；发布时 MQ 不可用仍靠重建脚本补偿。
- migration 基线执行 `01-schema.sql` + `02-bootstrap.sql`，不执行 `99-dev-seed.sql`；
  新环境没有 demo 账号；回滚基线会清空业务表，只在空库 / 测试库执行。
- 重建锁是单实例内存锁；多实例要换 Redis 锁。重建窗口内的新写入不会进新版本。
- `ai-stream.service.ts`（1080 行）、`graph-build.service.ts`（1162 行）等大文件。
- BOT / 演示数据会污染检索评测；生成 baseline 前先跑 `eval:clean -- --apply`。
- 阶段 A 批次 1/2/3 与 B 批次 4 / 5 / 6a / 6b / 6c / 6d / 6e 已提交；BOT-1…10 全部通过；
  `telemetry` / `social` 等新模块仍可能没注册或没建表，不要假设它们能跑。
- `CLAUDE.md` 里 `stash@{0}` 的说法已过期；`git stash list` 为空。
