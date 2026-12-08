---
name: tdd
description: knowledge-hub 的测试驱动开发 —— 红→绿循环、接缝分层、Jest/Supertest/Playwright 命令、fake 外部模型、评测门禁。写功能、修 bug、补测试时使用；先读 project-guide。
---

# Test-Driven Development（knowledge-hub 版）

TDD 是红 → 绿循环。这份 skill 是循环的参考：好测试长什么样、接缝在哪、命令怎么跑、
哪些坑不要踩。每轮循环前后都看，不要写完再补。

## 先读

- `CONTEXT.md`：测试名和接口用项目术语。
- 相关 ADR / spec：`docs/adr/`、`docs/specs/`。
- 受影响模块的 `project-guide` 规则。

## 什么是好测试

- 通过**公开接口**验证行为，不测私有方法 / 内部协作。
- 测试读起来像规格：「用户能发布文档并检索到」比「调用了 save 三次」好。
- 重构实现时测试不应该红；行为变了才红。
- 期望值来自独立真源（金标、手算例、spec），不要用代码同样算法重算。

## 接缝在哪

**只测已确认的接缝。** 写测试前先写下这次要测的接缝，跟用户确认；
spec 里已经确认过的，不要重新问。

| 层 | 位置 | 跑法 |
| --- | --- | --- |
| ① 纯函数 | `server/src/**/*.spec.ts` | `pnpm --dir apps/api test` |
| ② Service | `server/src/**/*.service.spec.ts`，fake 端口 | `pnpm --dir apps/api test` |
| ③ API 契约 | `server/test/*.e2e-spec.ts`（Supertest + Nest 应用） | `pnpm --dir apps/api test:e2e` |
| ④ E2E | `tests/e2e/*.spec.ts`（Playwright，Phase 2） | `pnpm test:e2e`（待接） |
| 评测门禁 | `server/src/ai/eval/*.spec.ts` + `eval:ci` | 见 [EVAL.md](../../../docs/EVAL.md) |

选择：

- 纯计算（RRF、去重、指标、上下文预算、压缩、ACL 条件）→ ①。
- 业务规则（检索、分块、pipeline 编排）→ ②，用 fake ES / reranker / repo。
- 状态码、DTO、鉴权、OpenAPI → ③。
- 跨前后端接线、缓存失效、真实持久化 → ④（Phase 2）。
- 检索质量、生成质量、拒答 → 评测门禁，不是单测。

## 命令

```bash
# 全量 Jest（rootDir=src，当前 2 个 spec / 44 tests）
pnpm --dir apps/api test

# 单文件（内循环用）
pnpm --dir apps/api exec jest src/ai/eval/retrieval-metrics.spec.ts

# API 契约（Phase 2）
pnpm --dir apps/api test:e2e

# 类型检查 / 前端构建
npx tsc --noEmit -p server/tsconfig.json
pnpm --dir apps/web build

# 评测（需要基础设施 / 模型 Key；eval:retrieval / eval:ci 已接入）
pnpm --dir apps/api eval:rag
pnpm --dir apps/api eval:retrieval
pnpm --dir apps/api eval:ci
```

## 反模式

- **实现耦合**：mock 内部协作、测私有方法、绕过接口查数据库。
- **同义反复**：期望值用代码同样算法算出来，测试永远绿。
- **横切**：先写一整套测试再写实现；应该一条测试 → 一点实现 → 下一条。

## 外部依赖怎么 fake

- ES：fake `VectorIndexService` / `RetrievalPort`，返回固定 `ChunkHit[]`。
- Embedding / rerank：fake `EmbeddingPort` / `RerankPort`，固定维度 / 固定分数。
- LLM：fake `LlmPort`，返回结构化 JSON；不要真调模型。
- MinerU：fake 解析结果；不要依赖外部 token。
- Redis / MQ：fake 端口或内存实现。
- 真实模型 / MinerU 只进评测流水线 / nightly，不进单测 / 普通 CI。

## 评测不是单测

- 单测 fake 外部模型，跑得快、结果稳定。
- 评测调真实模型，跑得慢、有成本，用来比较 baseline。
- 改检索 / 分块 / 模型必须跑评测；单测全绿不代表检索质量没退化。
- 评测门禁阈值见 [EVAL.md](../../../docs/EVAL.md)。

## 三个容易踩的坑

- **时区 / 时间**：涉及 `publishTime`、`createdAt` 的断言注入固定时间，不要读 `Date.now()`。
- **ES 排序**：BM25 / kNN 的 `_score` 不可比；测试 RRF 时用固定排名，不要断言原始分数大小。
- **ACL**：检索测试必须覆盖公开 / 团队 / 本人 / 无权四种情况；过滤条件下推到 ES，
  不要在应用层先取再过滤。

## 循环纪律

- **红先于绿**：先写会失败的测试，再写最小实现。
- **一次一个切片**：一个接缝、一条测试、一点实现。
- **重构不在循环里**：重构放 review 阶段（`code-review` / `simplify`）。
- **接缝选错了就停下**：如果实现中发现 spec 的接缝不对，告诉用户，不要自己换一个接着写。
