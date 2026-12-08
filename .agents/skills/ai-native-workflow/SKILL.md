---
name: ai-native-workflow
description: knowledge-hub 的 AI Native 交付流程 —— 审问需求、落 spec、画布 review、（仅 UI 需求）线框图与设计系统、TDD 开发、测试与评测、本地演示、文档回写、画布报告。适合改接口契约、跨多模块、要设计选择的大需求；小功能走 feature-loop，修 bug 走 bugfix-loop。
---

# AI Native 交付流程（knowledge-hub 版）

```
审问 → spec → 画布 review →（UI 需求才做设计）→ TDD → 测试/评测 → 本地演示 → 文档 → 报告
```

这是模板 `ai-native-workflow` 的项目专用版。**借流程纪律，不借运行时**：
knowledge-hub 是 NestJS + TypeORM + ES/Neo4j/RabbitMQ + React/AntD，
不是 Workers/Hono/D1；没有 Storybook，也没有 stage/production 部署。
所以不要照搬模板的 `pnpm test:all`、`wrangler`、`db:migrate:local`、Storybook MCP 等命令。

## 先选流程

| 需求 | 走哪个 skill | 人参与 |
| --- | --- | --- |
| **大需求**：改接口契约、跨多个模块、要设计选择、一个上下文装不下 | 本 skill | 3～5 次 |
| **小功能**：现有组件能拼、无契约变更、最多给已有表加字段 | `feature-loop` | 2 次 |
| **bug**：有复现步骤、当前现象、预期结果 | `bugfix-loop` | 2 次 |

判断不了就看「方向错了代价大不大」：代价大走本 skill。
三条都先读 `project-guide`。

## 阶段 0：确认起点

```bash
git status --short
git log --oneline -3
npx tsc --noEmit -p server/tsconfig.json
```

- 当前分支 `feature/ai-friendly-refactor`；不要假设它停在上次看到的位置。
- 工作区可能还有未接完的 WIP；先说明现状，不要盲目重构。
- 如果 `tsc` 已经红，先判断是不是本次改动引入的；不是就记录，不要顺手修无关错误。

## 阶段 1：审问与 spec

1. **审问**：用 `grilling`（无状态）或 `grill-with-docs`（顺带更新 `CONTEXT.md` 和 ADR）。
   一轮轮问到决策树前沿清空。
2. **落 spec**：用 `write-spec` 产出 `docs/specs/<YYYY-MM-DD>-<需求名>.md`。
   spec 必须写清：
   - 问题与方案；
   - 用户故事；
   - 验收标准（每条能跑出绿/红）；
   - 测试接缝（哪一层、哪个文件）；
   - 评测方案（检索/生成指标，跑哪个数据集）；
   - 非目标；
   - 涉及层与路径（后端 / 前端 / 检索 / 评测 / 文档）。
3. **画布 review**：用 `excalidraw-diagram` 把 spec 的结论排成图元，
   模块标题 **Spec Doc**；不要 render 整份 md。
4. **停下等用户确认**。用户改 spec 就更新画布并重新 review，不要自行进开发。

## 阶段 2：设计（仅 UI 需求）

- **纯后端 / 检索 / 评测需求：整段跳过。**
- **UI 新页面或新组件**：`product-wireframe` → `design-system`。
  - 本项目已有 AntD 设计语言，没有独立 `DESIGN.md`；只更新受影响的部分，不重做全量。
  - 线框图和设计稿只在画布上，不强行落仓库文件。
- **改老页面、不新增组件**：跳过线框图；直接按现有页面模式实现。

## 阶段 3：TDD 开发

1. 按 spec 的「测试接缝」逐条做红 → 绿，用 `tdd` skill。
2. **垂直切片**：一条测试 → 一点实现 → 下一条；不要先写一整套测试再写实现。
3. 只改接缝涉及的模块；不要顺手重构 30k 行平台。
4. 外部依赖走端口 / fake：
   - ES、embedding、rerank、LLM、MinerU 在测试里 fake；
   - 真实模型只在评测流水线 / nightly。
5. 文件尽量 <500 行；大文件先拆职责再加分支。
6. 每轮跑单文件测试；切片做完跑全量：

```bash
pnpm --dir apps/api test
npx tsc --noEmit -p server/tsconfig.json
pnpm --dir apps/web build
```

## 阶段 4：测试与评测

| 改动 | 必须跑 |
| --- | --- |
| 纯函数 / service | `pnpm --dir apps/api test` |
| API / DTO / 契约 | Supertest 契约测试 + `tsc` |
| 前端页面 | `pnpm --dir apps/web build` + 本地浏览器走查 |
| 检索 / 分块 / 模型 | `eval:retrieval` + `eval:ci` |
| 评测 / 门禁 | `docs/EVAL.md` 更新 baseline 与失败样例 |

评测命令的当前状态以 [EVAL.md](../../../docs/EVAL.md) 为准：
`eval:rag` / `eval:retrieval` / `eval:ci` 已接入；真实运行需要基础设施和模型 Key。
不要在普通单测 / PR CI 里调真实模型。

## 阶段 5：本地演示与验证

- 起真实栈：`cd apps/api && docker compose up -d`、`pnpm --dir apps/api start:dev`、
  `pnpm --dir apps/web dev`。
- 按 spec 的验收标准走一遍，留证据：接口响应、页面截图、trace、评测表。
- 涉及检索 / 分块 / 模型：给 before / after 指标，不只说“感觉好了”。
- 没有部署环境，**不要编造 stage / production 验证**；本地验证就写本地验证。

## 阶段 6：文档与报告

1. 判断要不要回写文档（见 `project-guide` 的「改完代码后」）：
   - 命令、分层、契约、表结构、评测口径变了 → 先跟用户确认写什么、写到哪。
   - 修正已写错的内容 → 直接改并说明。
2. 在画布上出 **开发完成报告**：改了什么、跑了什么、证据、遗留问题。
3. 用户要求提交时才提交；提交信息用英文或项目约定的格式，不提交 `.env` / Key。

## 硬规则

- **不重写 UI、不换栈**：AI 友好是加接缝，不是换模板前端/运行时。
- **只改本次接缝涉及的模块**；不要顺手重构 30k 行平台。
- **service 不 import HTTP 类型**；controller 不写 SQL；repository 不返回数据库行。
- **新表/新字段走 migration**；不依赖 `synchronize`。
- **没有测试 / 评测证据，不算完成**。
- **不提交** `.env`、API Key、模型 Key。
- **没有 stage/production 命令**；当前只做本地验证。以后有部署再加这一段。
- 模板的 `worktree-manager`、`storybook-ui`、`backend-slice`、`page-integration` 不适用于本项目；
  需要时用本项目的 `project-guide` + `tdd`。

## 和模板的差异

| 模板 | knowledge-hub |
| --- | --- |
| Workers/Hono/D1 | NestJS + TypeORM + ES/Neo4j/RabbitMQ |
| Storybook + play() | Jest + Supertest + Playwright（Phase 2） |
| `pnpm test:all` | `pnpm --dir apps/api test` + `tsc` + `client build` + `eval:ci` |
| stage/production + wrangler | 暂无部署；本地验证，RUNBOOK 记录未来流程 |
| Engineer sub-agent | 当前会话直接做；大改动可拆多轮 |
| 强制 worktree | 当前在 `feature/ai-friendly-refactor` 上增量改 |
