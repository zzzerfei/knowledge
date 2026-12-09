# 项目规则

> `CLAUDE.md` 与 `AGENTS.md` 必须逐字相同：改一份就同步另一份。
> 当前阶段：内部团队知识库阶段 A 已完成；阶段 B 批次 4（monorepo）/ 5（shared /
> OpenAPI / CI）/ 6a（ES 索引 alias）/ 6b（MQ 幂等 / 重试 / DLQ）/ 6c（TypeORM
> migration）/ 6d（数据清理 / baseline / 反馈数据集）/ 6e（单机 Docker + 补 BOT）
> 已提交；7a-1（init SQL 拆分）、面试就绪修复（demo-clean / canary 同义扩展）已落地；MCP 延后；
> 分支 `feature/ai-friendly-refactor`；
> 当前设计以 [docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md) 为准。

## 开工前先读 project-guide

任何与代码相关的任务，开工前先读 [docs/project-guide.md](docs/project-guide.md) 和
[.agents/skills/project-guide/SKILL.md](.agents/skills/project-guide/SKILL.md)（或调用
`project-guide` skill）。包括：写功能、改 bug、重构、加测试、调依赖、评审代码。

这份项目不是 AI-native 模板的 Hono/Workers/D1 栈，而是旧知识库的 NestJS + TypeORM +
ES/Neo4j/RabbitMQ/Redis + React/AntD。分层和命令以 project-guide 为准，不要套模板的栈。

## 选流程

| 任务 | 走哪个 skill |
| --- | --- |
| 大需求：改接口契约、跨多模块、要设计选择 | `ai-native-workflow` |
| 小功能：现有组件能拼、无契约变更 | `feature-loop` |
| bug：有复现步骤和预期结果 | `bugfix-loop` |

三条都先读 `project-guide`；测试都走 `tdd`。skill 真身在 `.agents/skills/`，
`.claude/skills` 是指向它的软链。

## 这个项目的现状

- 能跑：文档上传/解析/发布、混合检索、引用问答、Agentic RAG、图谱、评测。
- 缺口：`ai-stream.service.ts` 等大文件难维护；多实例部署 / 告警未接。
- 阶段 A 批次 1/2/3 已提交；阶段 B 批次 4 / 5 / 6a / 6b / 6c / 6d / 6e、7a-1 已提交：`tsc` 0
  错误、118 个单测 / 38 个 e2e 通过、client `tsc -b` / Vite 构建通过；BOT-1…10 全部
  通过本机真实栈（`pnpm test:e2e:bot`，10 tests）；ES 别名、MQ 重试 / DLQ、TypeORM
  migration、新 baseline、单机 Docker 已落地。
- 当前目标不是重写，而是**在旧代码上补 AI 友好的接缝**：测试、契约、迁移、入口规则、小文件。
- 当前设计：[docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md)。
- 作品集版设计（部分目标已被取代）：[docs/specs/2026-12-08-ai-friendly-design.md](docs/specs/2026-12-08-ai-friendly-design.md)。
- 历史改造计划：[docs/specs/2026-12-07-ai-friendly-refactor.md](docs/specs/2026-12-07-ai-friendly-refactor.md)。
- 评测 / 运行手册：[docs/EVAL.md](docs/EVAL.md) · [docs/RUNBOOK.md](docs/RUNBOOK.md)。

## 命令

```bash
# 根目录
pnpm install

# 基础设施
cd apps/api && docker compose up -d
# 或 pnpm infra:up / pnpm infra:down

# 后端
pnpm dev:api                      # :3000；等价 pnpm --dir apps/api start:dev
pnpm --dir apps/api test          # Jest，rootDir=src，当前 14 个 .spec.ts / 118 tests
pnpm --dir apps/api test:e2e      # 当前 7 suites / 38 tests
pnpm --dir apps/api eval:rag      # 端到端实验
pnpm --dir apps/api eval:retrieval
pnpm --dir apps/api eval:ci       # 需要真实 Postgres / ES / 模型 Key
pnpm --dir apps/api es:aliases:migrate  # 旧 concrete ES 索引 → v0/v1 + alias；先停 API
pnpm --dir apps/api dlq:replay -- --queue=all  # 重放 DLQ；queue 可 all/rag/search/kg
pnpm --dir apps/api migration:show   # 查看 migration 状态
pnpm --dir apps/api migration:run    # 执行 migration
pnpm --dir apps/api migration:revert # 回滚最后一个；基线会清空业务表，仅测试库
pnpm --dir apps/api migration:test   # 临时空库跑 run / revert / 重跑
pnpm --dir apps/api eval:clean       # 清 BOT / 演示数据；默认 dry-run
pnpm eval:cases:export            # 反馈用例导出

# 前端
pnpm dev:web                      # :5173；等价 pnpm --dir apps/web dev
pnpm --dir apps/web build

# 根目录快捷脚本
pnpm typecheck                    # 两端 tsc
pnpm build                        # 两端构建
pnpm lint                         # ESLint + oxlint
pnpm openapi:generate             # 生成 shared OpenAPI / API 类型
pnpm openapi:check                # CI 检查生成 diff
pnpm check:file-size              # 新增/修改文件 500 行门禁
pnpm check:compose                # 校验 app + infra compose
pnpm docker:up                    # 一键起应用 + 基础设施；Web :8080
pnpm docker:down
pnpm verify                           # 本地与 CI 同链路
pnpm test:server
pnpm test:e2e:bot                 # Playwright BOT；需要本地基础设施 + apps/api + apps/web
pnpm eval:retrieval
pnpm eval:ci
```

## 硬约束

- **不重写 UI、不换栈**：AI 友好是加接缝，不是把 React/AntD 换成模板前端。
- **新表/新字段走 migration**：不要依赖 TypeORM `synchronize`；`01-schema.sql`（DDL）/
  `02-bootstrap.sql`（参考数据）与 migration 必须同步，保持新环境两条路结构一致；
  `99-dev-seed.sql` 只放本地演示数据，不执行于 migration。
- **ES 读写只走别名** `kh_chunk` / `kh_document`；重建写新版本并原子切别名，不要写死索引名。
- **MQ 消息带 `messageId`，消费保持幂等**；失败走统一重试 / DLQ，不要自己 nack 丢弃。
- **services 不 import HTTP 类型**；controllers 不写 SQL；repository 不返回数据库行。
- **外部模型 / MinerU 在测试里 fake**；真实调用只进 nightly eval，不进单测/CI。
- **不提交** `.env`、API Key、模型 Key。
- **文件尽量 <500 行**；改 `ai-stream.service.ts` 前先把工具定义拆到 `ai/tools/`。
- **只改本次接缝涉及的模块**；不要顺手重构 30k 行平台。
- 163 个未跟踪文件已分批提交为 WIP；新模块仍可能没注册到 `AppModule` 或没有对应表，
  改之前先确认依赖是否接完，不要直接删。`git stash list` 当前为空，不要再按
  `stash@{0}` 找改动。

## 改完代码后：判断要不要回写文档

命中任一信号就考虑更新 `docs/project-guide.md`：

- 加了一层 / 改了分层职责 / 挪了目录；
- 引入或移除依赖，尤其带架构含义的；
- 改了命令（package.json scripts）；
- 踩到上游文档与实际不符的坑；
- 改了表结构、接口契约、跨端共享类型；
- 现有文档因这次改动变得不准确。

## 更新文档前：先跟用户确认

不要直接改文档。先说明「写什么、写到哪个文件、为什么值得写」，逐条过四问：
会重现吗？不写会重踩吗？是决策/经验而不是抄文档吗？现有文档没有等价内容吗？
任一条答“否”就不写。修正已经写错的内容例外，直接改并说明。
