# 内部团队知识库 AI 友好改造 v2（A/B 两阶段）

- 状态：阶段 A 批次 1/2/3 已提交；阶段 B 批次 4 / 5 / 6a / 6b / 6c / 6d / 6e 已提交；
  索引 alias、MQ 可靠性、TypeORM migration、新 baseline、单机 Docker 已落地；
  BOT-1…10 全部通过本机真实栈（10 tests）；MCP 延后
- 日期：2026-12-07
- 分支：`feature/ai-friendly-refactor`
- 定位：**团队内部知识库**（单组织、单租户），不是作品集、不是对外 SaaS
- 取代：`docs/specs/2026-12-08-ai-friendly-design.md` 里的作品集目标；保留其技术决策
  （ADR-0001 ~ ADR-0007）与「不重写 UI / 不换栈」约束
- 相关：`docs/adr/` · `docs/EVAL.md` · `docs/RUNBOOK.md` · `CONTEXT.md`

## 问题陈述

团队要把这个知识库真正用起来，但现在有三类问题挡住它：

1. **可见性没有落到“库”上。** 文档仍按作者 / 团队 / 公开逐篇判断；库已经是组织边界，
   但库可见性没有继承到文档和检索。结果是：库管不了文档、库可见性变了要重建索引、
   图谱和文档搜索各有一套过滤，容易出现“这个团队不该看到的文档被搜到”。
2. **反馈闭环是断的。** `kh_ai_feedback` 表、点赞点踩服务、观测页都有，但服务没注册、
   接口没暴露、聊天页没有按钮、管理端没有处理入口，低分回答无法变成可回归的评测用例。
3. **工程骨架撑不住持续修改。** 仓库不是 monorepo，前后端各自锁依赖；没有 OpenAPI，
   前端 509 行类型手写；只有 2 个 spec / 44 个测试；没有 API 契约测试、没有真实页面
   BOT、没有 CI 门禁；库 / 观测等新模块没注册、页面没路由，构建能过但功能是死的。

这三类问题如果一次全做，范围会变成 6–10 周的重构，团队迟迟用不上。所以拆成两阶段：
**阶段 A 让团队用起来，阶段 B 把工程骨架立对。**

## 解决方案

**阶段 A（先能用，2–3 周）**：保留原 `client/` + `server/` 结构，只改主链路接缝；
阶段 B 再迁入 `apps/web` + `apps/api`。

1. **接死模块**：注册 `LibraryModule` / `ObservabilityModule` / `AiFeedbackService`，
   挂上库页、观测页和反馈入口；只接主链路需要的模块，不盲目全接。
2. **库级可见性**：知识库是唯一的可见性边界。文档归属库并继承库可见性；检索、问答、
   文档搜索统一按可读库过滤。作者保留“只读自己文档”的窄例外；一个库可以关联多个团队。
3. **反馈闭环**：聊天页点赞 / 点踩；管理端有反馈列表、详情、处理状态；低分反馈可
   提升为版本化评测用例，`eval:ci` 能加载并回归。
4. **最小稳定性**：`/health` 存活 + `/ready` 关键依赖；观测页接线；反馈与 trace 关联。

**阶段 B（工程硬化，A 稳定后）**：不改变用户行为，只加工程接缝。

1. **monorepo**：`apps/web` + `apps/api` + `packages/shared`；先只搬目录和根脚本，
   再加 OpenAPI 生成类型和 CI。
2. **索引与队列**：版本索引 + alias / 回滚；MQ 幂等 / 重试 / DLQ；TypeORM migration。
3. **评测与部署**：重跑 baseline、反馈用例进数据集、补全 BOT、单机 Docker 设计。

技术栈不变：NestJS + TypeORM + PostgreSQL / MongoDB / Elasticsearch / Neo4j /
RabbitMQ / Redis / RustFS；前端 React 19 + Vite + Ant Design 6 + React Router。
阶段 B 新增的只是工程层：pnpm workspace、`packages/shared`、OpenAPI、Supertest、
Playwright、CI。

## 用户故事

### 员工（普通用户）

- **US-1** 作为员工，我想要登录后只看到自己有可见性的知识库和文档，以便不会在列表里看到别的团队的内容〔阶段 A〕
- **US-2** 作为员工，我想要搜索和问答只检索我能读的库，以便回答不会引用我看不到的文档〔阶段 A〕
- **US-3** 作为员工，我想要证据不足时得到明确拒答，以便不会把模型编的内容当成知识库答案〔阶段 A〕
- **US-4** 作为员工，我想要对回答点赞 / 点踩并填写原因，以便把我的判断反馈给管理员〔阶段 A〕
- **US-5** 作为员工，我想要上传 / 编辑文档时选择所属知识库，以便文档进入正确的可见性边界〔阶段 A〕
- **US-6** 作为员工，我想要在文档列表和搜索结果里按库筛选，以便快速定位某个库的内容〔阶段 A〕

### 知识库负责人 / 管理员

- **US-7** 作为库负责人，我想要创建 / 编辑知识库并设置可见性（公开 / 团队 / 私有）和检索参数，以便控制谁能读、怎么检索〔阶段 A〕
- **US-8** 作为库负责人，我想要在库内添加 / 移除 / 迁移文档，以便文档归属和索引保持一致〔阶段 A〕
- **US-9** 作为库负责人，我想要重建某个库的索引并看到重建状态，以便改分块 / 模型后能恢复检索〔阶段 A〕
- **US-10** 作为系统管理员，我想要管理用户 / 角色 / 团队并给库分配负责人和团队，以便权限边界可运营〔阶段 A〕
- **US-11** 作为管理员，我想要查看低分反馈的列表和详情（问题、回答、引用、trace），以便定位是哪一轮问答出了问题〔阶段 A〕
- **US-12** 作为管理员，我想要给反馈标记「已处理 / 忽略」并填写说明，以便团队知道这条反馈的处置结果〔阶段 A〕
- **US-13** 作为管理员，我想要把一条反馈提升为评测用例并补充期望（可答 / 拒答、金标文档、要点），以便修复后能回归〔阶段 A〕
- **US-14** 作为管理员，我想要运行评测回归并看到 baseline 对比与失败样例，以便判断这次改动有没有让质量变差〔阶段 A 跑通，阶段 B 固化 baseline / 门禁〕

### 运维 / 开发

- **US-15** 作为运维，我想要看到系统健康、索引覆盖、队列积压、检索质量和 trace，以便出问题时先定位〔阶段 A 接观测页；阶段 B 补 alias 维度〕
- **US-16** 作为运维，我想要通过索引别名重建 / 回滚索引，以便重建失败时不破坏线上检索〔阶段 B〕
- **US-17** 作为运维，我想要 MQ 消费失败可重试、进 DLQ、可重放，以便索引任务不会静默丢失〔阶段 B〕
- **US-18** 作为运维，我想要表结构变更走 migration 且可重复执行，以便新环境能一次建对、旧环境能安全升级〔阶段 B〕
- **US-19** 作为开发者，我想要在 monorepo 里用根命令安装 / 启动 / typecheck / lint / test / build，以便不用记两套命令〔阶段 B〕
- **US-20** 作为开发者，我想要用 fake 端口写单测、用 Supertest 写 API 契约测试，以便不连真实 ES / LLM / MinerU 也能验证行为〔阶段 A 抽本次接缝端口；阶段 B 补全五层〕
- **US-21** 作为开发者，我想要用 Playwright 在真实页面上跑主链路（登录 → 库 → 上传 → 发布 → 搜索 → 问答 → 引用 → 反馈 → 处理 → 评测用例），以便跨端接线有回归〔阶段 A 跑 4 条；阶段 B 补齐〕
- **US-22** 作为开发者，我想要用单机 Docker 起应用 + 基础设施的完整本地栈，以便后续部署到服务器时不用重做编排〔阶段 B〕

## 验收标准

### 阶段 A · 库级可见性

- **AC-1** 库可见性规则可判定：公开库所有登录用户可读；团队库仅关联团队、负责人、管理员 / 审核员可读；私有库仅负责人、管理员 / 审核员可读；文档继承所属库的可见性；作者保留只读自己文档的窄例外；一个库可关联多个团队。〔覆盖 US-1, US-7〕
  - **怎么验**：纯函数测试覆盖公开 / 单团队 / 多团队 / 私有 / 负责人 / 作者 / 管理员 / 审核员 / 无权限；后台测试验证库列表和文档列表的可见结果；真实页面 BOT-1 用两个团队账号走一遍。
- **AC-2** 检索与问答只返回可读库的内容：混合检索、文档搜索、Agentic RAG 的 ES 过滤条件都是可读 `library_id` 集合；用户没有任何可读库时直接返回空 / 拒答，不调用 ES 和模型。〔覆盖 US-2, US-3〕
  - **怎么验**：纯函数测试检查 `libraryVisibilityFilter` 生成的 `terms.library_id`；后台测试用 fake ES 端口断言过滤条件与无库短路；真实页面 BOT-2 用无权账号提问，确认无引用或拒答。
- **AC-3** 库可见性变更即时生效：把库从团队 A 改为团队 B 后，A 的下一次检索不再命中，B 命中；不要求重建索引。〔覆盖 US-7, US-8〕
  - **怎么验**：后台测试用 fake 库仓库 / fake ES 验证请求时的可读库集合变化；阶段 B 由 BOT-3 在两个账号上变更前后各问一次。
- **AC-4** 文档必须归属一个库：创建 / 编辑 / 上传文档时 `libraryId` 必填（缺省落到默认库）；只能选择当前用户可读的库；文档迁移库后 chunk 与文档索引的 `library_id` 更新；文档列表和搜索支持按库筛选。〔覆盖 US-5, US-6, US-8〕
  - **怎么验**：后台测试覆盖 DTO 校验 400、无权库 403、默认库兜底；真实页面 BOT-2 上传时选库、迁移后在目标团队搜到；纯函数测试库归属解析。
- **AC-5** 图谱按最小暴露处理：本期图谱入口和接口只对管理员开放；普通用户看不到入口、直接访问返回 403；图谱结果不进入检索 / 问答主链路。〔覆盖 US-1, US-2〕
  - **怎么验**：后台测试验证图谱接口的 admin 守卫；真实页面 BOT-1 附带检查普通用户看不到入口；人工走查确认图谱不是主链路依赖。
- **AC-6** 管理员 / 审核员不受库可见性限制；管理员能管理用户 / 角色 / 团队，并能给库分配负责人和团队。〔覆盖 US-7, US-10〕
  - **怎么验**：后台测试角色矩阵和库分配接口；真实页面 BOT-10 走管理员视角；人工走查用户 / 角色 / 团队页仍可用。

### 阶段 A · 反馈闭环

- **AC-7** 员工可以对自己的 assistant 消息点赞 / 点踩并填写原因；同一消息重复提交是修改，取消是删除；刷新会话后按钮状态保留；无权评价别人的消息。〔覆盖 US-4〕
  - **怎么验**：后台测试 `AiFeedbackService` 的 upsert / remove / listForSession 与越权 404；真实页面 BOT-7 前置准备一条点踩反馈，阶段 B 再由 BOT-6 覆盖按钮交互细节。
- **AC-8** 管理员能看到反馈列表，可按评分、状态、时间、库筛选；详情展示问题、回答、引用、trace 和脱敏用户信息。〔覆盖 US-11〕
  - **怎么验**：后台测试分页 / 筛选 / admin 权限；真实页面 BOT-7 管理员看到低分反馈并打开详情；普通用户访问返回 403。
- **AC-9** 管理员可以把反馈标记为 `open / triaged / dismissed`，填写处理说明；状态、处理人、处理时间持久化；重复操作幂等。〔覆盖 US-12〕
  - **怎么验**：后台测试状态流转 / 权限 / 幂等；真实页面 BOT-7 标记后刷新仍保留。
- **AC-10** 管理员可以把一条反馈提升为评测用例，补充期望（可答 / 拒答、金标文档标题、要点、不得包含）；用例进入版本化评测数据；重复提升幂等。〔覆盖 US-13〕
  - **怎么验**：纯函数测试反馈到评测用例的映射；后台测试提升接口和幂等；真实页面 BOT-7 提升后在用例列表看到；BOT-8 在阶段 B 覆盖导出 / 版本化 / 重复提升。
- **AC-11** `eval:retrieval` / `eval:ci` 能加载原有数据集和反馈用例；输出 baseline 对比；检索主指标、干扰 Top1、P95、生成指标或 judge 失败率超过阈值时退出码非 0；失败样例按 `docs/EVAL.md` 的表格记录。〔覆盖 US-14〕
  - **怎么验**：阶段 A 用现有脚本跑通并记录一次结果；阶段 B 重跑 baseline、固化门禁和 nightly；纯函数测试 gate 比较；人工走查 `docs/EVAL.md` 的 baseline 和失败样例更新。

### 阶段 B · 工程骨架与契约

- **AC-12** 仓库是 pnpm monorepo：根目录有 `pnpm-workspace.yaml`，包含 `apps/web`、`apps/api`、`packages/shared`；原 `client/`、`server/` 目录已迁入；根命令 `pnpm install / dev / build / typecheck / lint / test` 可用。〔覆盖 US-19〕
  - **怎么验**：后台测试检查 workspace 配置和根脚本；人工走查目录结构；在干净检出上按 README 跑一遍。
- **AC-13** OpenAPI 是前后端契约真源：`GET /openapi.json` 可访问，`/docs` 可打开；`pnpm openapi:generate` 生成 `packages/shared` 的 API 类型；CI 重新生成后与仓库无 diff；本次新增 / 修改的接口在前端使用生成类型。〔覆盖 US-19, US-20〕
  - **怎么验**：后台测试 `/openapi.json` 200 且包含库、反馈、评测用例 schema；CI 检查生成 diff；人工走查前端 API 层 import。
- **AC-14** 分层测试有可执行入口：阶段 A 先覆盖纯函数、service（fake 端口）、API 契约和 4 条 BOT；阶段 B 补齐其余 BOT、评测门禁和构建 / CI 层；单测不连真实 ES / LLM / MinerU。〔覆盖 US-20, US-21〕
  - **怎么验**：后台测试跑 Jest / Supertest；真实页面阶段 A BOT-1/2/7/10，阶段 B BOT-3/4/5/6/8/9；评测门禁跑 `eval:ci`；CI 只跑不依赖外部服务的层。
- **AC-15** 根 `pnpm lint` 统一跑 ESLint（后端）+ oxlint（前端）；CI 跑 install / typecheck / lint / test / build；500 行上限由脚本检查，只检查新增 / 修改文件，存量文件走 allowlist；新增文件不得绕过。〔覆盖 US-19, US-20〕
  - **怎么验**：后台测试检查 CI 配置和脚本退出码；人工走查一次故意超 500 行的新文件被拦下，存量大文件不误报。
- **AC-16** `packages/shared` 导出生成的 API 类型和跨端常量（角色、权限码、文档状态、库可见性）；前后端不再各写一份；`pnpm typecheck` 能发现契约漂移。〔覆盖 US-19, US-20〕
  - **怎么验**：纯函数 / 类型检查；后台测试 import 共享常量；人工走查重复定义已删除。
- **AC-17** 本地开发命令可用：`pnpm infra:up` 起基础设施，`pnpm dev:api` / `pnpm dev:web` 起两端，Vite 代理不变；README / RUNBOOK 的命令已更新。〔覆盖 US-19, US-22〕
  - **怎么验**：后台测试检查脚本存在；人工走查按 README 从干净检出启动。

### 阶段 A / B · 稳定性与运维

- **AC-18** 健康检查分层：`GET /health` 只做存活；`GET /ready` 检查关键依赖 PostgreSQL / ES / Redis，返回 `{ ok, checks }`，不返回 secret；Neo4j / RabbitMQ 故障标 `degraded`，不让整个服务 503；关键依赖故障时 503 并标明失败项。〔覆盖 US-15〕
  - **怎么验**：后台测试用 fake 端口覆盖正常 / 关键故障 / 可选依赖降级；人工走查本地 curl。
- **AC-19** 索引使用别名：`kh_chunk` / `kh_document` 指向版本索引；重建写新版本，成功后原子切换别名，失败保留旧版本；回滚把别名切回旧版本；检索只读别名。迁移顺序（本机存量已验证）：旧 concrete 数据复制到 `_v0`（回滚副本）和 `_v1`（当前），删除旧 concrete，别名指向 `_v1`；后续重建只保留当前与上一版。`library_id` 过滤已在阶段 A 落地。〔覆盖 US-9, US-16〕
  - **怎么验**：后台测试用 fake ES 覆盖创建 / 切换 / 失败 / 回滚；真实页面 BOT-9（阶段 B）管理员触发重建并搜索；人工走查 ES alias。
- **AC-20** MQ 消费可靠：消息带 `messageId`；consumer 幂等；失败最多重试 3 次，仍失败进 DLQ；提供重放命令；发布失败可用重建脚本补偿。〔覆盖 US-17〕
  - **怎么验**：后台测试 consumer 幂等 / 重试 / DLQ（fake MQ）；人工走查 RUNBOOK 的重放步骤。
- **AC-21** 表结构变更走 TypeORM migration：现有 SQL migration 纳入流程；`migration:run` / `migration:revert` 可重复执行；不依赖 `synchronize`；新环境与旧环境结构一致。〔覆盖 US-18〕
  - **怎么验**：`pnpm --dir apps/api migration:test` 在临时空库跑 6 个 migration、核对 19 张表，再全部 revert 并重跑；人工走查 `init.sql` 与 migration 的差异。
- **AC-22** 管理员能看到系统状态页：健康、库维度索引覆盖、队列积压、检索质量、gaps、trace；`ObservabilityModule` 已注册，页面有路由；普通用户 403；阶段 B 索引覆盖按 alias 维度展示。〔覆盖 US-14, US-15〕
  - **怎么验**：后台测试 `/admin/observability/*` 权限和返回结构；真实页面 BOT-10 管理员打开页面，阶段 B BOT-9 覆盖 alias 维度；普通用户 403。
- **AC-23** 一次问答的 `trace_id` 贯穿意图、改写、召回、rerank、grader、生成；反馈记录带 `trace_id`；管理员能从反馈详情跳到 trace；阶段 B 补齐各阶段 span。〔覆盖 US-11, US-15〕
  - **怎么验**：后台测试 trace_id 传递和反馈关联；真实页面 BOT-7 从反馈详情打开 trace；阶段 B 人工走查完整 span。

### 阶段 B · 部署准备

- **AC-24** 单机 Docker 设计可落地：提供 API / Web 的 Dockerfile 和一份应用 + 基础设施的 compose 配置，能在本机一条命令起完整栈；真实服务器部署、HTTPS、备份、SLA 不在本期。〔覆盖 US-22〕
  - **怎么验**：`pnpm check:compose` 校验 app + infra compose（已进 `pnpm verify` / CI）；本机实测 `pnpm docker:up` 起 API + Web + 基础设施，从 `http://localhost:8080` 登录；真实部署不做。

## 测试决策

### 接缝

最高接缝是 **API 契约 + 真实页面 BOT**：跨端接线、权限、持久化、索引生效这类行为，
只在真实 Nest 应用和真实页面上判定。纯函数和 service 测试是同一行为的快速反馈，
不重复断言 UI 细节。

**阶段 A 先抽本次接缝需要的端口**：`RetrievalPort`（ES / embedding / rerank 的门面）、
`LibraryAccessPort`（可读库解析）、`FeedbackRepository`（反馈 / 评测用例持久化）。
当前 `HybridRetrievalService` 直接依赖具体 `VectorIndexService` / `EmbeddingService` /
`RerankerService`，`LibraryService` / `AiFeedbackService` 直接用 `EntityManager`；
不抽端口，service 测试只能 mock 具体类，接缝不成立。阶段 B 再补 `IndexPort`、
`QueuePort`、`TracePort`。

| 层 | 接缝 | 位置 | 说明 |
| --- | --- | --- | --- |
| ① 纯函数 | `resolveReadableLibraries`、`libraryVisibilityFilter`、`feedbackToEvalCase`、`compareGate`、`resolveDocumentLibrary` | `apps/api/src/**/*.spec.ts` | 先例：现有 `document-access.spec.ts`、`retrieval-metrics.spec.ts`；期望值来自手算例和 spec，不用实现重算 |
| ② Service | `LibraryService`、`HybridRetrievalService`、`AiFeedbackService`、`FeedbackEvalService`、`ObservabilityService` | `apps/api/src/**/*.service.spec.ts` | 用 fake `RetrievalPort` / `LibraryAccessPort` / `FeedbackRepository` / fake 队列；ES 返回固定 `ChunkHit[]`，不测原始 BM25 分数 |
| ③ API 契约 | `/libraries`、`/documents`、`/search`、`/ai/chat`、`/ai/feedback`、`/admin/feedback`、`/admin/eval-cases`、`/admin/observability`、`/health`、`/ready`、`/openapi.json` | `apps/api/test/*.e2e-spec.ts` | Supertest + Nest testing module；fake 端口 / 测试 JWT；覆盖 200 / 400 / 403 / 404 |
| ④ 真实页面 BOT | 阶段 A：BOT-1 / 2 / 7 / 10；阶段 B：BOT-3 / 4 / 5 / 6 / 8 / 9 | `tests/e2e/*.spec.ts` | Playwright + 本地真实栈；默认不进 PR CI，按需 / nightly 跑 |
| 评测门禁 | 检索消融、端到端 judge、反馈用例、baseline 比较 | `apps/api/src/ai/eval/*.spec.ts` + `eval:retrieval` / `eval:ci` | 真实模型只在这里调；单测一律 fake；阶段 B 固化 baseline |
| 构建 / 契约门禁 | workspace、typecheck、lint、test、build、OpenAPI diff、500 行检查 | 根脚本 + CI（阶段 B） | 不依赖外部服务；挡住“能编译但契约漂移 / 文件失控” |

外部依赖 fake 约定：ES、embedding、rerank、LLM、MinerU、Redis、MQ 都用端口 fake；
真实模型 / MinerU 只进评测流水线 / nightly。测试名和接口用 `CONTEXT.md` 的术语：
知识库、文档、可见性、索引别名、评测基线、回归门禁。

### 端到端验收用例

阶段 A 只跑 **BOT-1 / BOT-2 / BOT-7 / BOT-10**；其余在阶段 B 随对应批次补。

- **BOT-1** 〔阶段 A，验证 AC-1, AC-6〕
  - 前置：两个团队账号 A / B，一个管理员账号；三个库：公开库、团队 A 库、管理员私有库；每个库各有一篇已发布文档
  - 步骤：1. A 登录看库列表和文档列表 2. B 登录看同样两页 3. A 直接访问团队 B 库详情 4. 管理员看全部
  - 预期：A 看到公开库 + 团队 A 库；B 看到公开库；私有库只有管理员可见；直接访问无权库显示无权限 / 空；文档列表与库列表一致
  - 截图：A / B 各一张库列表，一张无权访问提示
- **BOT-2** 〔阶段 A，验证 AC-2, AC-4〕
  - 前置：团队 A 库有文档《差旅报销》，团队 B 库有文档《发布流程》；A 账号只属于团队 A
  - 步骤：1. A 在问答里问《发布流程》的具体问题 2. A 问《差旅报销》的具体问题 3. 点开第二条回答的引用
  - 预期：第一问拒答或明确说没有足够信息，不出现团队 B 文档引用；第二问带引用 [1]，点开能回到团队 A 文档
  - 截图：两轮问答和引用抽屉
- **BOT-3** 〔阶段 B，验证 AC-3〕
  - 前置：团队 A 库默认对团队 A 可见；管理员已登录
  - 步骤：1. A 问一个库内问题，确认命中 2. 管理员把库可见性改为团队 B 3. A 再问同一问题 4. B 问同一问题
  - 预期：A 第二次不再命中 / 拒答；B 命中；期间没有触发重建索引
  - 截图：变更前后 A 的两次回答，B 的一次回答
- **BOT-4** 〔阶段 B，验证 AC-4, AC-6〕
  - 前置：A 属于团队 A；准备一份 Markdown 文档
  - 步骤：1. A 上传文档时选择团队 A 库 2. 发布后 A 搜索标题 3. B 搜索标题 4. 管理员把文档迁到团队 B 库 5. B 再搜索
  - 预期：发布前搜不到；发布后 A 能搜到、B 搜不到；迁移后 B 能搜到、A 搜不到
  - 截图：上传表单的库选择、两次搜索结果
- **BOT-5** 〔阶段 B，验证 AC-5〕
  - 前置：普通用户 A 和管理员各一个
  - 步骤：1. A 登录找图谱入口并直接访问 `/graph` 2. 管理员打开图谱页
  - 预期：A 看不到入口或收到 403；管理员能看到图谱；图谱结果不出现团队 B 的文档
  - 截图：A 的 403 / 隐藏入口，管理员的图谱页
- **BOT-6** 〔阶段 B，验证 AC-7〕
  - 前置：A 完成一轮有引用的问答
  - 步骤：1. 点踩并填写原因 2. 刷新页面 3. 取消点踩 4. 点赞
  - 预期：点踩后按钮高亮、原因保留；刷新后状态还在；取消后恢复未评价；点赞后状态正确
  - 截图：点踩原因弹层、刷新后的按钮状态
- **BOT-7** 〔阶段 A，验证 AC-8, AC-9, AC-10, AC-23〕
  - 前置：至少一条点踩反馈，带 trace_id
  - 步骤：1. 管理员打开 `/admin/feedback` 2. 筛选低分 3. 打开详情 4. 从详情跳到 trace 5. 标记 triaged 并写备注 6. 提升为评测用例并填期望 7. 刷新并确认用例列表
  - 预期：列表出现该反馈；详情显示问题、回答、引用、用户脱敏信息；trace 可打开并看到检索阶段；状态和备注持久化；用例出现；普通用户访问 403
  - 截图：反馈列表、详情、trace、处理后的状态、用例列表
- **BOT-8** 〔阶段 B，验证 AC-10〕
  - 前置：一条已提升为评测用例的反馈
  - 步骤：1. 再点一次提升 2. 打开评测用例列表 3. 执行导出 4. 检查导出文件
  - 预期：重复提升不产生重复用例；导出文件包含该用例且批次稳定；用例可被 `eval:ci` 加载
  - 截图：重复提升后的列表、导出结果
- **BOT-9** 〔阶段 B，验证 AC-19, AC-22〕
  - 前置：管理员登录；一个已有文档的库
  - 步骤：1. 打开系统状态页 2. 触发该库重建 3. 观察状态 4. 重建完成后搜索该库文档
  - 预期：状态从 running 变 done；状态页显示索引覆盖、队列、健康；重建期间和完成后搜索可用；失败路径由后台测试 fake ES 覆盖
  - 截图：状态页、重建状态、重建后的搜索结果
- **BOT-10** 〔阶段 A，验证 AC-1, AC-2, AC-4, AC-7, AC-9, AC-10, AC-14〕
  - 前置：干净测试库 + seed 用户 / 团队 / 库；一份可上传文档
  - 步骤：1. 员工登录 2. 进入库列表 3. 上传文档并选库 4. 发布 5. 搜索 6. 问答并点开引用 7. 点踩填原因 8. 管理员处理反馈 9. 提升为评测用例 10. 导出
  - 预期：十步全部成功；引用能回跳；反馈状态正确；用例进入导出数据集
  - 截图：关键步骤拼图（上传、搜索、问答引用、反馈处理、用例导出）

## 实现决策

### 技术栈

| 层 | 选型 | 本次决策 |
| --- | --- | --- |
| 前端 | React 19 + Vite + Ant Design 6 + React Router | 保留；阶段 B 新增接口使用 OpenAPI 生成类型 |
| 后端 | NestJS 11 + TypeORM + Mongoose | 保留；阶段 A 抽本次接缝端口，阶段 B 补 OpenAPI |
| 元数据 | PostgreSQL | 保留；阶段 A 加库团队关联表；阶段 B 走 TypeORM migration |
| 正文 | MongoDB | 保留；不并回 PostgreSQL |
| 检索 | Elasticsearch 8 + IK | 保留；阶段 A 索引增加 `library_id`；阶段 B 别名 + 版本索引 |
| 图谱 | Neo4j | 保留但降级：阶段 A 起只对管理员开放，不进主链路 |
| 队列 | RabbitMQ | 保留；阶段 B 补幂等、重试、DLQ |
| 缓存 | Redis | 保留；可读库集合可选缓存 |
| 对象存储 | RustFS（S3 兼容） | 保留 |
| 模型 | DeepSeek / 通义 embedding / rerank | 保留；真实调用只进评测 / nightly |
| 包管理 | pnpm workspace | 阶段 B 新增：`apps/*` + `packages/*` |
| API 契约 | `@nestjs/swagger` + `openapi-typescript` | 阶段 B 新增 |
| 测试 | Jest + Supertest + Playwright | 阶段 A 加 Supertest / 4 条 BOT；阶段 B 补全 |
| CI | GitHub Actions（默认） | 阶段 B 新增；没有 GitHub 时用同一组根脚本 |

### 库级可见性

- **唯一的可见性边界是知识库**。库可见性规则：`is_public` 全员可读；关联的团队
  （`kh_library_team` 可多个）+ 负责人可读；两者都为空则只有负责人可读；管理员 /
  审核员不受限。
- **一个库可关联多个团队**：新增 `kh_library_team(library_id, team_id)` 关联表；
  现有 `kh_library.team_id` 迁移进关联表，列保留一个版本做兼容，标记弃用。这样
  “研发规范”可以同时给后端和前端团队，不必复制库。
- **文档继承库**：文档的 `libraryId` 必填（缺省落默认库）。文档原有的 `is_public` /
  `teamId` 不再参与可见性判断，列保留一个版本做兼容，标记为弃用。
- **作者只读例外**：作者始终能读自己写的文档（只读），即使不在库的团队里；写 /
  管理仍要求能读库或库负责人 / 管理员。这是唯一保留的文档级例外，避免“换团队后
  自己写的东西突然看不到”。
- **检索时解析可读库集合**：请求进来先算当前用户可读的 `library_id` 列表，再把它作为
  ES 的 `terms` 过滤条件。库可见性变更即时生效，不需要重建索引；代价是每次检索一次
  库查询，后续可加短 TTL 缓存。
- **文档迁移库要重建该文档索引**：chunk 和文档索引都要更新 `library_id`；库可见性本身
  变化不触发重建。
- **图谱最小暴露**：阶段 A 起图谱入口和接口只对管理员开放，不进检索 / 问答主链路；
  等有了多跳收益证明再补普通用户的库级过滤。

### 反馈闭环

- **服务接线**：`AiFeedbackService` 注册到 AI 模块，实体加入 TypeORM 实体列表；新增
  员工接口（写 / 删 / 回填）和管理员接口（列表 / 详情 / 处理 / 提升）。
- **数据模型**：`kh_ai_feedback` 增加 `status`（`open / triaged / dismissed`）、
  `admin_note`、`handled_by`、`handled_at`、`promoted_case_id`；新增
  `kh_eval_case` 存反馈提升的用例（来源反馈、问题、期望、金标、导出批次）。
- **评测数据版本化**：管理员的提升动作写数据库工作集；导出命令把已批准的用例写成
  版本化 JSON 数据集，`eval:ci` 读文件而不是直接读库。数据库只做工作流，评测可复现。
- **权限**：新增 `feedback:manage`、`eval:manage` 权限码，写进 init.sql 和 migration；
  管理员 / 审核员默认拥有；普通用户只能写自己的反馈。

### 工程骨架（阶段 B）

- **目标结构**：`apps/web`（原 client）、`apps/api`（原 server）、`packages/shared`
  （生成的 API 类型 + 跨端常量）、根 `tests/e2e`、根 `docs` / `.agents` 保留。
- **搬迁顺序**：先只搬目录 + 根 workspace + 根脚本（1a），业务零改动，跑通 `tsc` /
  现有测试 / client build / compose 后再做 OpenAPI / shared 类型 / CI（1b）。1a 单独
  一个 PR + tag，出问题能整体回滚。
- **OpenAPI**：DTO / controller 补 Swagger 注解；暴露 `/openapi.json` 和 `/docs`；
  `openapi:generate` 输出到 `packages/shared`；CI 检查重新生成无 diff。前端旧
  `types.ts` 分阶段迁移，本次至少让新增 / 修改接口用生成类型。
- **lint**：保留后端 ESLint + 前端 oxlint，不引入 Biome；根 `lint` 串行跑两端；
  500 行脚本只检查新增 / 修改文件，存量文件走 allowlist。
- **测试**：后端 Jest 保留；阶段 A 加 Supertest 契约层和 4 条 BOT；阶段 B 补齐其余
  BOT 和 CI；前端暂不引入组件测试 / Storybook，页面行为由 BOT 覆盖。
- **CI**：默认 GitHub Actions；跑 install / typecheck / lint / test / build / OpenAPI
  diff；E2E 和真实模型评测不进默认 PR CI。

### 稳定性与运维

- **health**：`GET /health` 只做存活；`GET /ready` 检查 PG / ES / Redis；Neo4j /
  RabbitMQ 标记 `degraded`，不让整个服务 503。
- **索引别名（阶段 B）**：迁移顺序：现有 `kh_chunk` / `kh_document` 先建 `_v1` 版本、
  迁 / 重建旧数据、切别名、保留旧索引；之后重建写新版本、成功后切别名、失败保留旧
  版本、回滚切回。检索只读别名。
- **MQ（阶段 B）**：每条消息带 `messageId`；consumer 用 Redis `SETNX` 或处理记录表
  判重；失败最多 3 次指数退避，之后进 `.dlq`；提供重放命令；outbox 本次不做。
- **migration（阶段 B）**：现有 SQL migration 纳入 TypeORM migration 流程；新表 /
  字段写迁移；init.sql 与 migration 保持同构；不依赖 `synchronize`。
- **观测页**：阶段 A 注册 `ObservabilityModule`，给 `ObservabilityPage` 加
  `/admin/observability` 路由；阶段 B 补 alias 维度的索引覆盖。

### 模块接线

- **只接主链路需要的模块**：`LibraryModule`、`ObservabilityModule`、AI 反馈服务。
  `category` / `social` / `notification` / `version` / `share` 等未注册模块不盲目全接，
  本期只保留已有可用入口；需要时另开需求。
- **前端路由**：`LibrariesPage` 挂到 `/libraries`；`ObservabilityPage` 挂到
  `/admin/observability`；新增 `/admin/feedback`；聊天页消息气泡增加点赞 / 点踩。
- **上传 / 编辑**：文档创建 / 编辑 DTO 增加 `libraryId`；上传表单和编辑页增加库选择；
  搜索页和文档列表增加库筛选。

### 文档

- **阶段 A 开工前先做文档一致性**：给 `docs/specs/2026-12-08-ai-friendly-design.md`
  加状态横幅（部分目标被本 spec 取代），把 `docs/project-guide.md`、`CLAUDE.md` /
  `AGENTS.md` 的入口指向更新，`CONTEXT.md` 把「作品集主线」改为「内部知识库主链路」，
  并补「库级可见性」「库团队关联」术语。两份互相矛盾的真源比没有文档更糟。
- **阶段 A 结束后回写**：`README.md`、`docs/RUNBOOK.md`、`docs/EVAL.md` 的命令和
  评测口径；阶段 B 搬迁后再更新目录和 monorepo 命令。
- 按项目规则，更新前先跟用户确认写什么、写到哪；修正已写错的内容例外。

## 开发批次

### 开发批次

**批次 1（阶段 A）：接死模块 + 库级可见性**

- **Goal**：让知识库成为唯一可见性边界，文档继承库可见性，检索 / 问答 / 文档搜索统一过滤
- **输入**：`kh_library` / `kh_library_team` 表、LibraryModule / LibraryService、文档实体、ES 索引
- **验收标准**：AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-14（A 部分）
- **交接物**：抽 `RetrievalPort` / `LibraryAccessPort`；`library_id` 写入索引；可读库过滤；库页面 / 上传选库；纯函数 / service / 契约测试；BOT-1、BOT-2

**批次 2（阶段 A）：反馈闭环**

- **Goal**：把点赞点踩、管理端处理、评测用例回流接通
- **输入**：`kh_ai_feedback` 表、AiFeedbackService、AiMessageEntity、ObservabilityService 的反馈查询
- **验收标准**：AC-7, AC-8, AC-9, AC-10, AC-11（A 部分）, AC-23（A 部分）
- **交接物**：抽 `FeedbackRepository`；员工反馈接口与聊天按钮；管理端反馈页；`kh_eval_case`；导出命令；BOT-7
- **状态（2026-12-08）**：批次 2 已完成并提交；完成时 `85` 单测 / `27` API 契约通过，
  BOT-1/2/7 已通过本机真实栈。批次 3 后全量为 89 单测 / 33 契约；完整阶段 span 仍按
  AC-23 留阶段 B。

**批次 3（阶段 A）：最小稳定性 + 主链路**

- **Goal**：把观测、health 和 trace 接上，跑通一条完整主链路
- **输入**：ObservabilityModule / Page、现有 trace / 日志、seed 数据
- **验收标准**：AC-18, AC-22（A 部分）, AC-23（A 部分）, AC-14（A 部分）
- **交接物**：`/health` + `/ready`、观测页路由、反馈到 trace 的跳转、BOT-10、阶段 A 评测结果记录
- **状态（2026-12-08）**：已实施并提交；`/ready` 已接 PG / ES / Redis，Neo4j / RabbitMQ
  降级；`ObservabilityModule` 注册、`/admin/observability` 路由已挂；BOT-10 通过；检索消融
  实测已记录到 [EVAL.md](../../EVAL.md) §4.3。完整阶段 span 仍按 AC-23 留阶段 B。

**批次 4（阶段 B）：monorepo 搬迁 + 根脚本（1a）**

- **Goal**：只搬目录和 workspace，业务行为零改动，验证可回滚
- **输入**：现有 client / server、根 package.json、两端 lockfile、compose 配置
- **验收标准**：AC-12, AC-17
- **交接物**：`apps/web` + `apps/api` + 根 workspace + 根脚本；`tsc` 0 错误、现有测试绿、client build 通过、compose 可起；单独 PR + tag
- **状态（2026-12-08）**：已实施并提交；`pnpm install / typecheck / test / build`
  通过，BOT-1/2/7/10 通过；`packages/shared` 先落最小包，类型/常量在批次 5 填充。

**批次 5（阶段 B）：shared / OpenAPI / CI + 五层测试（1b）**

- **Goal**：建立共享契约、生成类型和 CI 门禁
- **输入**：各 controller / DTO、前端 API 层、GitHub Actions
- **验收标准**：AC-13, AC-14（B 部分）, AC-15, AC-16
- **交接物**：`/openapi.json` + `/docs`、`packages/shared`、根 lint / typecheck / test / build、CI、500 行 allowlist
- **状态（2026-12-08）**：已实施并提交；`/openapi.json` 与 `/docs` 200；`packages/shared`
  导出角色 / 权限 / 文档状态 / 库可见性常量与生成的 `api-types.d.ts`；根 `lint` / `ci`、
  GitHub Actions、500 行门禁已接；91 单测 / 38 契约 / BOT 4 通过。

**批次 6（阶段 B）：索引 / 队列 / 评测 / 部署准备**

- **Goal**：补索引 alias、MQ 可靠性、migration、baseline 和单机 Docker
- **输入**：ES 索引、MQ consumer、SQL migration、eval baseline、docker-compose
- **验收标准**：AC-11（B 部分）, AC-19, AC-20, AC-21, AC-22（B 部分）, AC-24
- **交接物**：alias / reindex / rollback、DLQ 重放、migration 流程、新 baseline、反馈数据集、单机 compose、BOT-3/4/5/6/8/9
- **进度（2026-12-08）**：6a（alias / 重建 / 回滚）、6b（MQ 幂等 / 重试 / DLQ）、
  6c（TypeORM migration）、6d（数据清理 / baseline / 反馈数据集）、6e（单机 Docker +
  补 BOT）已提交。

**批次 6a（阶段 B）：ES 索引 alias / 重建 / 回滚**

- **Goal**：索引生命周期可回滚，重建不再有半成品索引
- **验收标准**：AC-19、AC-22（B 部分的 alias 维度）
- **交接物**：`IndexAliasManager`、版本索引、`es:aliases:migrate`、系统状态页别名展示 /
  回滚、BOT-9
- **状态（2026-12-08）**：已实施并提交（`8f24725`）；本机旧 concrete 索引已迁移为
  `kh_chunk_v1` / `kh_document_v1` 并保留 v0；重建串行化、全量成功才切别名；系统状态页
  展示当前 / 上一版并可回滚；97 单测 / 38 e2e / BOT 5 条通过，`pnpm verify` 全链路通过。

**批次 6b（阶段 B）：MQ 幂等 / 重试 / DLQ / 重放**

- **Goal**：消费失败不丢任务，重复投递不重复处理
- **验收标准**：AC-20
- **交接物**：`messageId`、Redis SET NX 幂等、指数退避重试、`*.dlq`、`dlq:replay`、
  状态页 DLQ 积压、消费 / 重试 / DLQ / 重放测试
- **状态（2026-12-08）**：已实施并提交（`dc086eb`）；消息带 `messageId`（同时写 AMQP
  属性）；消费者用 Redis 抢占 + done 标记幂等，崩溃重投可接管；首次失败后重试 3 次
  （500 / 1000 / 2000ms），耗尽进入 `*.dlq`；`pnpm --dir apps/api dlq:replay -- --queue=all`
  重放；本机实测非法消息 4 次尝试后入 DLQ、重放后再次入 DLQ。

**批次 6c（阶段 B）：TypeORM migration**

- **Goal**：表结构变更可重复执行，新环境与旧环境同构
- **验收标准**：AC-21
- **交接物**：`data-source.ts`、`DATABASE_ENTITIES`、基线 + 5 个存量 SQL migration、
  `migration:run` / `revert` / `show`、空库 `migration:test`
- **状态（2026-12-08）**：已实施并提交（`a0e7c1b`）；基线 migration 执行幂等
  `init.sql`，5 个存量 SQL 各自提供 up/down；`migration:test` 在临时库验证空库执行 6 个
  迁移、19 张业务表、全部 revert 后重跑；本地库已执行并记录 6 个迁移。

**批次 6d（阶段 B）：数据清理 / baseline / 反馈数据集**

- **Goal**：评测数据干净、baseline 可复现、反馈用例可导出回归
- **验收标准**：AC-11（B 部分）、AC-10（B 部分）
- **交接物**：`eval:clean`、新 policy / tech baseline、`eval-feedback-cases.json`、
  BOT-8、EVAL 失败样例
- **状态（2026-12-08）**：已提交（`3eb4e2d`）；`eval:clean` 清 17 篇 BOT 文档和 2 条
  BOT 用例；语料回到 101 篇；policy `retrieval-v2+feedback-1`、tech `retrieval-tech-v1`
  重新生成 baseline（`548fa74`），两种数据集 `eval:ci` 均 PASS；反馈用例重复提升 /
  重复导出幂等，BOT-8 通过。

**批次 6e（阶段 B）：单机 Docker + 补 BOT**

- **Goal**：一条命令起应用 + 基础设施，补齐剩余 BOT
- **验收标准**：AC-24、AC-3、AC-4、AC-5、AC-7
- **交接物**：API / Web Dockerfile、nginx SSE 反代、compose `app` profile、
  `check:compose`、BOT-3/4/5/6
- **状态（2026-12-09）**：已实施并提交（`50b8b9c`）；`pnpm docker:up` 实测起 API + Web +
  基础设施，`http://localhost:8080` 可登录 / 搜索 / 走 nginx `/api` 代理；
  `pnpm check:compose` 已进 `pnpm verify` 与 CI；普通用户图谱入口 / 直达路由改为管理员
  才可见；BOT-1…10 全部通过本机真实栈（10 tests）。

## 不在范围内

- 真实服务器部署、域名 / HTTPS、备份策略、SLA、监控告警；阶段 B 只做单机 Docker 设计。
- 多租户 / SaaS / 计费 / 多组织隔离；本期是单组织内部知识库。
- SSO / LDAP / 企业微信 / 飞书登录；沿用现有 JWT + 角色 + 权限码。
- Confluence / 飞书 / Notion 等外部文档源连接器；本期仍以上传为主。
- UI 重做 / 新设计系统 / 换 TanStack / Tailwind / Storybook；保留 React + AntD，
  反馈页复用现有管理页模式。
- 迁移到 Cloudflare Workers / Hono / D1；ADR-0002 已拒绝，D1 撑不起 ES 的 BM25 + 向量。
- 移除 MongoDB / Neo4j / RabbitMQ / Redis；保留现栈。
- 普通用户使用图谱；本期图谱只对管理员开放。
- 对外 REST / MCP / API Key / 限流 / 审计服务；服务化后置（ADR-0007 的 Phase 4）。
- 前端组件测试 / Storybook；页面行为由 BOT 覆盖。
- 全平台测试覆盖；只覆盖本次主链路和接缝。
- 单测 / 普通 CI 调真实模型或 MinerU；真实调用只进评测 / nightly。
- Outbox；本期用重建脚本兜底。

## 补充说明

### 模板 vs 现状差距清单

| 阶段 | 缺口 | 现状 | 本次目标 |
| --- | --- | --- | --- |
| A | 库模块 | `LibraryModule` 未注册；`/libraries` 返回 404；`LibrariesPage` 无路由 | 注册模块、挂路由、文档归属库 |
| A | 可见性 | 文档级作者 / 团队 / 公开；ES 无 `library_id` | 库级继承 + 作者只读例外；索引带 `library_id`；统一过滤 |
| A | 多团队库 | `kh_library.team_id` 单值 | `kh_library_team` 关联表 |
| A | 库统计 | `kh_chunk` 聚合查 `library_id`，但 mapping / source 没有该字段 | 写入并索引 `library_id`，统计可用 |
| A | 反馈 | 表 / 服务 / 观测查询存在；服务未注册、无接口、无 UI、无管理端 | 员工反馈 + 管理端处理 + 评测回流 |
| A | 观测 | `ObservabilityModule` 未注册；`ObservabilityPage` 无路由 | 注册模块、挂路由、权限守卫 |
| A | 端口 | service 直接依赖具体 ES / EntityManager | 抽本次接缝端口，service 测试可 fake |
| A | health | 没有统一健康接口 | `/health` + `/ready`，可选依赖降级 |
| B | 仓库结构 | 原 `client/` + `server/` 两个独立包，各自 lockfile | 已迁入 `apps/web` + `apps/api` + `packages/shared`，根 lockfile |
| B | 共享契约 | 前端 `types.ts` 509 行手写；无 OpenAPI | `/openapi.json` + 生成类型 + CI diff |
| B | 分层测试 | 阶段 A 后约有 4 条 BOT + 本次接缝测试；仍无完整契约 / CI | 五层接缝；BOT-3/4/5/6/8/9；CI |
| B | lint / CI | 后端 ESLint、前端 oxlint，无统一入口 / CI | 根 lint + GitHub Actions + 500 行 allowlist |
| B | 索引生命周期 | 固定索引名 `kh_chunk` / `kh_document`；重建有半成品风险 | 版本索引 + alias + 回滚 |
| B | MQ | 消费失败 nack 不重回队列；无重试 / DLQ / 幂等 | 幂等 + 3 次重试 + DLQ + 重放 |
| B | migration | 只有 SQL migration + init.sql；无 TypeORM 流程 | TypeORM migration run / revert |
| B | 评测 | baseline 停在旧 SHA；policy 题太容易；rerank 硬干扰偏高 | 重跑 baseline；反馈用例；门禁 |
| B | 部署 | 只有基础设施 compose；无应用 Dockerfile | 单机应用 + 基础设施 compose |
| B | 文档 | project-guide / CONTEXT 仍写作品集；命令是 client / server | 改为内部知识库 + monorepo 命令 |

### 风险与待确认

1. **作者只读例外**：已按建议保留；作者能读自己的文档，但写 / 管理仍要求能读库或
   库负责人 / 管理员。如果团队希望作者始终能编辑自己的文档，需要再放宽一格。
2. **多团队库**：已加 `kh_library_team`；现有 `kh_library.team_id` 会迁移进关联表并
   保留一个版本。如果团队只想要一个团队，也可以先只用主团队。
3. **反馈用例导出**：工作集在数据库，评测读版本化 JSON 文件；如果希望完全自动、
   不经过导出，需要改评测 runner 直接读库（可复现性会下降）。
4. **lint 工具**：保留 ESLint + oxlint，不引入 Biome；如果更想要模板的 Biome，
   需要在阶段 B 改。
5. **CI 平台**：默认 GitHub Actions；没有 GitHub 时用同一组根脚本，CI 配置另接。
6. **数据规模**：按内部团队（几十用户、数千文档、单机 ES / PG）设计；不做分片 /
   多集群。
7. **图谱**：本期只对管理员开放；如果内部团队需要普通用户用图谱，另开需求补库级过滤。
8. **阶段 A 时间盒**：按 2–3 周设计；如果超时，优先保 AC-1/2/7/10（库权限 + 反馈 +
   主链路），把 AC-11/22/23 的完整度推到阶段 B，不要拖垮“能用”。
9. **alias 迁移顺序**：旧 concrete 数据复制成 v0（回滚副本）/ v1（当前）后再删旧索引、
   切别名；本机已按此迁移。后续重建只保留当前与上一版，baseline 在 ACL / 索引改完后重跑。
10. **500 行脚本**：只检查新增 / 修改文件，存量 `ai-stream.service.ts`（1080 行）、
    `graph-build.service.ts`（1162 行）走 allowlist，避免一上来就红。
11. **旧 spec 冲突**：阶段 A 开工前先做文档一致性；否则 project-guide / CLAUDE 仍会
    把 agent 引向作品集目标。

### 追溯自检

- 22 条 US 均有至少一条 AC 覆盖；24 条 AC 均写了「怎么验」。
- 阶段 A 跑 4 条 BOT（BOT-1/2/7/10），阶段 B 补 6 条（BOT-3/4/5/6/8/9），全部 10 条已通过；
  跨端接线 / 权限 / 持久化 / 索引生效类 AC 都有 BOT 或阶段 B 明确承接。
- 需要真实模型 / 基础设施的只有 AC-11（评测门禁），明确不进默认 CI；BOT 默认
  也不进 PR CI。
