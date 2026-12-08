# AI 友好知识库设计（作品集版）

> **状态：部分目标已被取代。** 当前定位与路线图以
> [内部团队知识库 A/B 两阶段](2026-12-07-internal-kb-ai-friendly-v2.md) 为准。
> 本文保留作品集阶段的技术决策与历史记录；其中「作品集目标 / 暂不服务化 /
> Phase 2–4」不再作为当前目标。

- 状态：设计已确认；Phase 1 已恢复绿色（`tsc` 0 / 44 tests / client 构建通过），
  baseline、OpenAPI、E2E 待 Phase 2/3
- 日期：2026-12-08
- 分支：`feature/ai-friendly-refactor`
- 目标：在不重写 UI / 技术栈的前提下，把现有多模块知识库改造成一条
  **可复现、可演示、可验证**的主线。
- 相关：[项目指南](../project-guide.md) · [ADR-0001](../adr/0001-ai-friendly-refactor.md) ·
  [ADR-0002](../adr/0002-keep-stack-ports-adapters.md) ·
  [ADR-0003](../adr/0003-openapi-contract.md) ·
  [ADR-0004](../adr/0004-elasticsearch-index-alias.md) ·
  [ADR-0005](../adr/0005-mq-idempotent-retry-dlq.md) ·
  [ADR-0006](../adr/0006-eval-baseline-gate.md) ·
  [ADR-0007](../adr/0007-mcp-deferred-readonly.md) ·
  [评测](../EVAL.md) · [Runbook](../RUNBOOK.md)

## 1. 背景

这是一个能跑的旧知识库：文档上传 / 解析 / 审核 / 发布、混合检索、Agentic RAG、
图谱、评测和完整 UI 都已存在。问题不在功能数量，而在：

1. **可验证性不足**：改检索参数、分块策略或模型后，无法稳定判断变好还是变坏。
2. **契约不稳定**：没有 OpenAPI，前端类型手写，接口一改就漂移。
3. **工程基线不绿**（Phase 1 已修）：工作区曾有 163 个未跟踪文件、18 个 `tsc` 错误；
   `eval:retrieval` / `eval:ci` 脚本曾未定义，`run-eval-ci` 还引用了不存在的导出。
   现在 163 个文件已分批提交，`tsc` 0 错误，评测脚本已接入；baseline 仍需重跑。
4. **服务边界缺失**：没有 API Key、审计、限流、MCP 入口；但当前不把对外服务作为目标。

作品集版本不追求“全平台整洁”，只追求一条主线：

```
上传 → 发布 → 检索 → 问答 → 引用 → 评测 → trace
```

所有设计围绕这条主线，只改接缝涉及的模块，不做 30k 行大重构。

## 2. 目标与非目标

### 2.1 目标

- **G1 可复现基线**：`pnpm test:all` 一条命令绿；`eval:ci` 能复现 baseline。
- **G2 AI 友好接缝**：外部依赖走端口，核心逻辑是纯函数，契约由 OpenAPI 生成。
- **G3 评测驱动检索**：数据集、指标、baseline、回归门禁、失败分析齐全。
- **G4 可演示证据**：一次问答的 trace 能看到 Query 改写、召回、rerank、grader、引用。
- **G5 可选 MCP**：最后做一个只读、单租户、API Key 的薄端点，作为服务能力证明。

### 2.2 非目标

- 不做多租户 / SaaS / 计费 / SLA。
- 不重写 UI、不换 React/AntD，不迁移到 Workers/Hono/D1。
- 不做多 Agent、不做自主长任务。
- 不在 CI 调真实模型；真实调用只进 nightly eval。
- 不追求全平台测试覆盖，只覆盖本次接缝涉及的模块。
- 不在本次把 MongoDB 正文并回 PostgreSQL；只作为中期可选项。

## 3. 用户故事

- **面试官 / 评审**：clone 仓库后能按 README 启动；`pnpm test:all` 通过；
  能看到评测表、trace 截图和一段 3 分钟 demo。
- **开发者 / AI**：先读 `AGENTS.md` / `CLAUDE.md` / `docs/project-guide.md`，
  能判断一个改动该落在哪一层；跑测试就知道有没有破坏契约。
- **使用者**：上传文档 → 审核发布 → 搜索 → 提问 → 得到带引用的回答；证据不足时明确拒答。
- **演示者 / 运维**：能重建索引、回滚索引、重放 DLQ、跑评测，不需要读源码猜命令。

## 4. 总体架构

### 4.1 保留现栈

| 层 | 选型 | 本次决策 |
| --- | --- | --- |
| 前端 | React 19 + Vite + Ant Design + React Router | 保留；补 OpenAPI 生成的客户端类型 |
| 后端 | NestJS 11 + TypeORM | 保留；补端口 / 适配器、OpenAPI、migration |
| 元数据 | PostgreSQL | 保留；新增 `library_id` 等字段走 migration |
| 正文 | MongoDB | 保留；中期再评估是否并回 PostgreSQL |
| 检索 | Elasticsearch 8 + IK | 保留；索引改为 alias + 版本 |
| 图谱 | Neo4j | 保留但降级为可选分支 |
| 队列 | RabbitMQ | 保留；consumer 加幂等、重试、DLQ |
| 缓存 | Redis | 保留 |
| 对象存储 | RustFS（S3 兼容） | 保留 |
| 模型 | DeepSeek / 通义 embedding / rerank | 保留 OpenAI 兼容接口；模型版本进 baseline |
| 追踪 | Langfuse / OpenTelemetry | 保留；`trace_id` 贯穿全链路 |

### 4.2 四类 AI 友好接缝

| 接缝 | 设计 | 验收 |
| --- | --- | --- |
| **端口 / 适配器** | `RetrievalPort`、`RerankPort`、`EmbeddingPort`、`LlmPort`、`IndexPort`、`QueuePort`、`TracePort`；service 只依赖接口 | 单测用 fake 端口，不连 ES / LLM |
| **纯函数** | RRF、去重、阈值、上下文预算、压缩、检索指标、ACL 条件构造 | 纯函数单测，毫秒级 |
| **契约** | DTO + `@nestjs/swagger` 生成 `/openapi.json`；`openapi-typescript` 生成客户端类型 | 类型生成不产生 diff |
| **运维接口** | `/health`、索引 alias、reindex / rollback、MQ retry / DLQ、migration | 可重建、可回滚、失败可重放 |

端口是 Nest 的 injection token；测试用同一个 token 注入 fake。服务层不允许 import
HTTP 类型；repository 不把数据库行直接丢给 controller。

### 4.3 模块边界

| 模块 | 职责 | 不允许 |
| --- | --- | --- |
| `auth` / `user` / `team` | 身份、角色、权限码、团队 | 不写检索逻辑 |
| `document` | 文档生命周期、审核、解析、可见性 | 不直接写 ES / Neo4j |
| `pipeline` | 分块、embedding、ES 索引、图谱抽取 | 不 import HTTP 类型 |
| `ai/retrieval` | 意图路由、Query 改写、混合检索、rerank、grader、上下文 | 不直接依赖具体 ES client |
| `ai/chat` | Agent 循环、工具注册、流式输出、引用 | 不内联检索 SQL / ES 查询 |
| `ai/eval` | 数据集、指标、runner、gate | 不依赖 controller |
| `observability` | trace、telemetry、反馈、统计 | 不改变业务结果 |
| `mq` | 发布 / 消费、重试、DLQ | 不让消费失败静默丢任务 |

### 4.4 数据与索引

- **PostgreSQL**：用户、角色、权限、文档元数据、会话、反馈、评测运行记录。
- **MongoDB**：文档正文；本次保留。
- **Elasticsearch**：`kh_chunk_vN` 存分块 + 向量；`kh_document` 存文档级关键词索引；
  对外统一用 alias `kh_chunk` / `kh_document`。
- **Neo4j**：实体关系；只有评测证明多跳问题有收益时才保留在主链路。
- **Redis**：对话短期记忆、验证码、可选的查询缓存。
- **RustFS**：原文件与解析图片。

本次需要补的字段：

- `DocumentEntity.libraryId`（当前新模块已引用，但实体没有）。
- chunk / ES mapping 的 `library_id`、`revision`。
- `AiMessageEntity.traceId`（反馈与 trace 关联）。

### 4.5 接口契约

- DTO 使用 class-validator；Swagger 注解补在 DTO / controller。
- `GET /openapi.json` 返回 OpenAPI 3.x（以 SwaggerModule 实际输出为准）；`/docs` 提供交互式控制台。
- `openapi-typescript` 生成 `apps/web/src/api-types.ts`；`apps/web/src/api/` 基于生成类型。
- CI 检查：重新生成后与仓库内文件无 diff。
- MCP 工具参数用 Zod / JSON Schema 描述，但业务逻辑复用同一 service；不在 MCP 层重写检索。

### 4.6 MCP（延后）

本次不做对外服务。MCP 只作为作品集最后一块证据：

- 只读、单租户、API Key。
- 工具：`search_knowledge`、`get_document`、`answer_with_citations`。
- 不做网关、不做多租户、不做计费 / SLA。
- 验收：`tools/list` + 至少一个只读工具真实调用成功。

## 5. RAG 全生命周期设计

### 5.1 离线建库

```
文档源 → 解析 / 清洗 → 结构感知分块 → 元数据 + ACL → Embedding → 双索引 → 发布 / 索引版本
```

- **解析**：MinerU 处理 PDF / Office / 图片；Markdown / txt 直读。
- **分块**：按 Markdown 标题递归切分；默认 512 token / 64 overlap；块内保留标题路径。
- **元数据**：`document_id`、`chunk_id`、`heading`、`library_id`、`team_id`、`author_id`、
  `is_public`、`doc_status`、`publish_time`、`revision`。
- **Embedding**：批量调用；模型名和维度写入索引与 baseline。生产没配 Key 应失败或标记
  `degraded`，不能静默用哈希向量降级。
- **索引**：BM25 + dense_vector 同索引；alias 指向版本索引。
- **发布**：三路 MQ（RAG / Search / KG）；发布失败可重试、可补偿。
- **质量检查**：空块、重复率、embedding 失败数、ACL 字段缺失。

### 5.2 预检索

- **鉴权 + ACL**：先确定可见范围，过滤条件下沉到 ES。
- **意图路由**：`chitchat` / `profile` / `kb` / `web` / `kb_then_web`；失败时落到 `kb`。
- **Query 改写**：消解指代、补同义词；后续可加多查询（multi-query）。
- **过滤**：库、分类、时间、文档类型；不允许在应用层先取再过滤。
- **缓存**：只对高频、无权限差异的查询做可选缓存；本次不强制。

### 5.3 检索中

- BM25 + dense 并行召回，各取 `RAG_HYBRID_TOP_K`（默认 20）。
- RRF 融合（默认 `RAG_RRF_C=60`）。
- 按 `document_id` 去重；保留 chunk 级引用。
- rerank 精排；按 `RAG_MIN_SCORE`（默认 0.4）过滤。
- 后续可选：父子块 / 邻接扩展 / MMR 多样性；只有评测证明有收益才加。

### 5.4 后检索

- **Grader**：判断命中资料是否足以回答；空结果不调模型。
- **改写重试**：不足时改写一次；失败或与上次相同则回退。
- **上下文预算**：默认 6000 token；system 15% / 检索 45% / 历史 25% / 输出 15%。
- **压缩**：单块超预算按问题相关性保留句子；重复块留占位，引用编号不跳号。
- **引用**：`[n]` 对应 chunk；回答必须能回到来源。
- **拒答**：证据不足明确说“知识库中没有足够信息”，不编造。
- **校验**：生成后做忠实度 / 引用支撑检查；失败时拒答或标记低置信。

### 5.5 图谱（可选）

- 仅当 eval 证明多跳问题有收益时保留在默认链路。
- 图谱抽取失败不影响文档发布和检索。
- 图谱结果只作为补充上下文，不替代 chunk 引用。

## 6. 评测设计

评测是质量门禁，不是单测。单测 fake 外部模型；评测才调真实模型。

### 6.1 数据集

| 数据集 | 语料 | 题目 | 版本 | 用途 |
| --- | --- | --- | --- | --- |
| policy | 23 篇 | 22（可答 18 / 不可答 4） | `retrieval-v2` | 检索消融 + 端到端 |
| tech | 100 篇 | 26（可答 20 / 不可答 6） | `retrieval-tech-v1` | 检索消融 |

每条题目包含：

- `query`
- `answerable`
- `relevantDocTitles`
- `hardNegativeTitles`
- `expectedIntent`
- `expectedRefusal`
- `keyPoints`
- `mustNotContain`

目标：policy 扩到 50–100 题，覆盖单文档、多文档、硬干扰、需要改写、闲聊/偏好。

### 6.2 指标

| 层 | 指标 |
| --- | --- |
| 检索 | Recall@5 / Recall@10、MRR@10、nDCG@10、干扰文档 Top1 率、P50 / P95 |
| 生成 | 意图匹配、工具策略、改写回路、Hit@5、Precision@5、误命中、完整性、忠实度、引用支撑、拒答质量 |
| 端到端 | 可答率、任务成功率、转人工率、延迟、成本 |
| 线上 | 点赞 / 点踩、引用点击、零结果率、拒答率、追问率 |

### 6.3 Baseline 与门禁

Baseline 必须记录：git SHA、数据集版本、语料规模、模型版本、检索参数、answerTopK。

当前 baseline（`apps/api/eval-baseline*.json`，gitSha `47a5d02`）：

| 数据集 | 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| policy | bm25 | 1.000 | 0.928 | 0.945 | 0.00 | 53ms |
| policy | vector | 1.000 | 0.935 | 0.952 | 0.25 | 800ms |
| policy | hybrid | 1.000 | 0.944 | 0.959 | 0.00 | 298ms |
| policy | hybrid-rerank | 1.000 | 1.000 | 1.000 | 0.50 | 1007ms |
| tech | bm25 | 0.900 | 0.703 | 0.775 | 0.17 | 16ms |
| tech | vector | 1.000 | 0.812 | 0.857 | 0.00 | 860ms |
| tech | hybrid | 1.000 | 0.817 | 0.864 | 0.33 | 352ms |
| tech | hybrid-rerank | 1.000 | 0.883 | 0.913 | 0.17 | 1552ms |

**已知问题（必须写进 EVAL.md 并分析）**：

1. policy 的 Recall@5 在所有模式都是 100%，说明题库太容易，指标区分度不够。
2. policy 的 hybrid-rerank 干扰 Top1 率 0.50，高于 hybrid 的 0；rerank 会把硬干扰排到第一，
   需要定位是模型问题、阈值问题还是数据问题。
3. hybrid-rerank 的 P95 在 tech 上 1552ms，成本/延迟需要进 demo 说明。

门禁阈值（来自 `eval-baseline.types.ts`）：

- 检索主指标下降 > 0.02 → 失败。
- 干扰 Top1 上涨 > 0.05 → 失败。
- P95 相对上涨 > 50% → 失败。
- 生成层指标下降 > 0.15 → 失败。
- judge 失败率上涨 > 0.10 → 失败。

### 6.4 运行频率

- 改检索 / 分块 / 模型：必须跑 `eval:retrieval` + `eval:ci`。
- 每晚：full agent eval。
- 每周：人工抽检 + 失败样例复盘。

### 6.5 失败分析

`docs/EVAL.md` 维护一张表：

| query | 期望 | 实际 | 原因 | 修复 | 前后指标 |
| --- | --- | --- | --- | --- | --- |

没有失败样例的评测报告不算完成。

### 6.6 作品集证据

- 一张 before / after 指标表。
- 一个失败案例：从现象 → 定位 → 修复 → 指标变化。
- 一张 trace 截图：Query 改写、召回、rerank、grader、引用。

## 7. 测试设计

| 层 | 内容 | 命令 |
| --- | --- | --- |
| ① 纯函数 | 指标、RRF、上下文预算、压缩、ACL | `pnpm test` |
| ② Service | 检索 service（fake ES / reranker）、pipeline（fake repo）、chat（fake LLM） | `pnpm test` |
| ③ API 契约 | Supertest + Nest 应用；auth、documents、search、chat、feedback；OpenAPI 快照 | `pnpm test` |
| ④ E2E | Playwright：登录 → 上传 → 发布 → 搜索 → 问答 → 引用 | `pnpm test:e2e` |
| 评测门禁 | 检索消融 + 端到端 judge + baseline 比较 | `pnpm eval:ci` |

约束：

- `pnpm test:all` 不包含真实模型评测；`eval:ci` 是独立质量门禁，可在本地或带 secret 的夜间流水线跑。
- 外部模型和 MinerU 在测试里 fake；真实调用只进评测流水线 / nightly eval。
- service 不 import HTTP 类型；repository 不返回数据库行。
- 文件尽量 <500 行；大文件先拆职责再加分支。
- 测试数据放 fixtures，不依赖生产数据。

## 8. 运维与恢复

- **trace**：middleware 生成 `trace_id`；AsyncLocalStorage 传递；每个阶段一个 span；
  Langfuse 可查。
- **health**：`GET /health` 检查 Postgres / ES / Redis / MQ；不返回 secret。
- **索引生命周期**：alias + 版本；reindex 写新索引；成功后切 alias；失败保留旧索引。
- **MQ 可靠性**：consumer 幂等键 + 3 次重试 + DLQ；漏索引用重建脚本补偿。
- **数据库**：TypeORM migration；基线化现有表结构；不依赖 `synchronize`。
- **Runbook**：启动、重建索引、回滚、DLQ 重放、migration revert 全部写进
  [RUNBOOK.md](../RUNBOOK.md)。

## 9. 路线图

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| Phase 0 设计 | 本 spec + 6 篇 ADR + EVAL + RUNBOOK | 设计评审通过，不改代码 |
| Phase 1 恢复绿色（已完成） | 修 18 个 tsc 错误；补 `eval:retrieval` / `eval:ci`；修 `run-eval-ci`；整理 163 个未跟踪文件 | `tsc` 0 错误；44 tests；client 构建通过；eval 脚本已接入 |
| Phase 2 验证接缝 | 纯函数 / service / API 测试；OpenAPI；migration；MQ retry / DLQ；拆大文件 | `pnpm test:all` 绿；`/openapi.json` 可访问 |
| Phase 3 评测优化 | 扩数据集；chunk 级 / 引用级指标；alias / reindex；多查询 / 父子块；阈值校准 | `docs/EVAL.md` 有 baseline + before/after |
| Phase 4 作品集证据 | trace 截图；demo 视频；README；可选只读 MCP | 一次问答全链路可演示；MCP `tools/list` + `search_knowledge` |

每个阶段只改该阶段接缝涉及的模块；不顺手重构全平台。

## 10. 验收标准

- [x] `npx tsc --noEmit` 0 错误（Phase 1）。
- [x] `pnpm test` 通过（44 tests，Phase 1）。
- [ ] `src` 下覆盖纯函数、检索 service、API 契约（目前只有 2 个纯函数 spec）。
- [ ] `pnpm test:e2e` 主链路通过（Phase 2）。
- [ ] `pnpm eval:retrieval` / `pnpm eval:ci` 可复现 baseline；退化时退出码非 0
  （脚本已接入，baseline 待重跑）。
- [ ] `GET /openapi.json` 可访问；客户端类型由 OpenAPI 生成（Phase 2）。
- [ ] 一次问答的 trace 可看到 Query 改写、召回、rerank、grader、引用（Phase 2）。
- [x] `docs/EVAL.md` 有数据集、指标、baseline、失败样例。
- [x] `docs/RUNBOOK.md` 有启动、reindex、rollback、DLQ、migration。
- [ ] README 能让人 10 分钟内启动并跑通 demo。
- [ ] 可选：MCP `tools/list` + `search_knowledge` 真实调用成功（Phase 4）。

## 11. 风险与取舍

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| policy 题库太容易（Recall@5=100%） | 指标看不出改进 | 扩题 + 加硬干扰 + 多文档题 |
| rerank 在 policy 上硬干扰 Top1=0.50 | 回答可能引用错文档 | 失败样例分析；阈值 / 模型 / 数据三方向排查 |
| LLM judge 不稳定 | 生成指标抖动 | 记录 judge 失败率；人工抽检；阈值只拦明显退化 |
| 163 个未跟踪文件 | 容易丢工作 / 混入无关改动 | 按模块分批 commit；先修 tsc |
| 模型成本 / 延迟 | demo 不稳定 | 缓存、topK 限制、nightly eval、超时 |
| Mongo + Neo4j 增加运维面 | 本地启动重 | 中期评估合并 / 关闭；不阻塞作品集主线 |
| 契约变更破坏前端 | 页面报错 | OpenAPI 生成 + 契约测试 + E2E |

## 12. 文档落点

- 本文件：`docs/specs/2026-12-08-ai-friendly-design.md`
- ADR：`docs/adr/0002`–`0007`
- 评测：`docs/EVAL.md`
- 运维：`docs/RUNBOOK.md`
- 入口：`docs/project-guide.md`、`CONTEXT.md`、`README.md`
- 修正：`CLAUDE.md` / `AGENTS.md` 里已经过期的 `stash@{0}` 说明
