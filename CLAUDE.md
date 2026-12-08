# 项目规则

> `CLAUDE.md` 与 `AGENTS.md` 必须逐字相同：改一份就同步另一份。
> 当前阶段：内部团队知识库阶段 A（批次 1 已提交；批次 2 反馈闭环已实施、待提交）；
> 阶段 B（monorepo / OpenAPI / CI / 索引 alias）后置；MCP 延后；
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
- 缺口：OpenAPI / TypeORM migration 流程还没有；BOT-10 待 A3；`ai-stream.service.ts`
  等大文件难维护；MQ 无重试/DLQ。
- 阶段 A 批次 1 已提交；批次 2 已实施待提交：`tsc` 0 错误、85 个单测 / 27 个 e2e 通过、
  client `tsc -b` / Vite 构建通过；BOT-1/2/7 已通过本机真实栈（`pnpm test:e2e:bot`，3 tests）。
- 当前目标不是重写，而是**在旧代码上补 AI 友好的接缝**：测试、契约、迁移、入口规则、小文件。
- 当前设计：[docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md)。
- 作品集版设计（部分目标已被取代）：[docs/specs/2026-12-08-ai-friendly-design.md](docs/specs/2026-12-08-ai-friendly-design.md)。
- 历史改造计划：[docs/specs/2026-12-07-ai-friendly-refactor.md](docs/specs/2026-12-07-ai-friendly-refactor.md)。
- 评测 / 运行手册：[docs/EVAL.md](docs/EVAL.md) · [docs/RUNBOOK.md](docs/RUNBOOK.md)。

## 命令

```bash
# 基础设施
cd server && docker compose up -d

# 后端
pnpm --dir server start:dev
pnpm --dir server test          # Jest，rootDir=src，当前 7 个 .spec.ts / 85 tests
pnpm --dir server test:e2e      # 当前 3 suites / 27 tests
pnpm --dir server eval:rag      # 端到端实验
pnpm --dir server eval:retrieval
pnpm --dir server eval:ci       # 需要真实 Postgres / ES / 模型 Key
pnpm --dir server eval:cases:export # 反馈用例导出

# 前端
pnpm --dir client dev           # :5173
pnpm --dir client build

# 根目录快捷脚本
pnpm test:server
pnpm test:e2e:bot              # Playwright BOT；需要本地基础设施 + server/client
pnpm eval:retrieval
pnpm eval:ci
pnpm eval:cases:export
```

## 硬约束

- **不重写 UI、不换栈**：AI 友好是加接缝，不是把 React/AntD 换成模板前端。
- **新表/新字段走 migration**：不要依赖 TypeORM `synchronize`。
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
