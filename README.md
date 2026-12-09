# knowledge-hub

一个面向团队内部的知识库：文档从上传、审核、发布，到全文检索、混合检索、Agentic RAG 问答、知识图谱，形成一条完整的知识生产与消费链路。

前端 React 管理台与服务端 NestJS API 同仓库维护：`apps/web` + `apps/api` +
`packages/shared`。

**项目定位**：基于开源知识库项目二次开发。重点不是再做一个 RAG demo，而是把
“上传 → 发布 → 检索 → 问答 → 引用 → 反馈 → 评测 → trace”这条内部知识库主链路
做成可评测、可回滚、可迁移的工程系统。

**当前状态**：118 个单测 / 38 个 API 契约 / 10 条 Playwright BOT（2026-12-09 本机
真实栈 10/10）；101 篇评测语料、BM25 / 向量 / 混合 / rerank 四模式消融；`eval:ci`
回归门禁；ES 版本索引 + 别名、MQ 幂等 / 重试 / DLQ、TypeORM migration、单机 Docker
已落地。

## 功能概览

- **文档生命周期**：草稿 / 待审核 / 已发布 / 已归档，发布支持可选的审核流程
- **异步发布管线**：文档发布后经 RabbitMQ 分发到三条索引链路
  - RAG 分块 + 向量化 → Elasticsearch 别名 `kh_chunk`（版本索引 `_vN`）
  - 文档级关键词索引 → Elasticsearch 别名 `kh_document`（版本索引 `_vN`）
  - 实体关系抽取 → Neo4j 知识图谱
- **混合检索**：BM25 关键词召回 + 向量 kNN 召回 → RRF 融合 → rerank 精排
- **Agentic RAG**：模型自主调用 `retrieve_knowledge` / `rewrite_query` / `web_search`，权限允许时并行调用 `retrieve_graph`；检索不足时改写再查，仍不足才联网
- **对话记忆**：Redis 短期热窗口 + PostgreSQL 持久化，可选接入 Mem0 长期记忆
- **权限与可见性**：JWT → 角色 → 权限码 → 资源归属四层校验；知识库是唯一可见性边界，文档继承库可见性（公开 / 团队 / 私有 + 负责人），作者保留只读自己文档的窄例外；管理员 / 审核员不受限，可读库集合下沉到 Elasticsearch 的 `library_id` 过滤
- **文件解析**：PDF / Word / PPT / Excel / 图片经 MinerU 转为 Markdown，图片回传 RustFS；txt / md 本地直读
- **可观测与评测**：可选接入 Langfuse / OpenTelemetry，内置 RAG 离线评测脚本

## 评测结果

当前 baseline 生成于 `b8445b9`（2026-12-09），语料 101 篇。详细口径、失败样例和门禁
见 [评测指南](docs/EVAL.md)。

| 数据集 | 模式 | Recall@5 | MRR@10 | nDCG@10 | 硬干扰 Top1 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| policy（22+1 题） | bm25 | 94.7% | 0.829 | 0.859 | 0.0% | 14 ms |
| policy | vector | 89.5% | 0.833 | 0.849 | 25.0% | 405 ms |
| policy | hybrid | 94.7% | 0.861 | 0.895 | 0.0% | 321 ms |
| policy | hybrid-rerank | 100% | 0.895 | 0.922 | 25.0% | 652 ms |
| tech（26 题） | bm25 | 90.0% | 0.712 | 0.782 | 16.7% | 5 ms |
| tech | vector | 100% | 0.807 | 0.853 | 0.0% | 249 ms |
| tech | hybrid | 100% | 0.817 | 0.864 | 33.3% | 232 ms |
| tech | hybrid-rerank | 100% | 0.883 | 0.913 | 16.7% | 548 ms |

两个结论：小语料上 Recall 会饱和，区分度在 MRR / nDCG；rerank 提升排序，但会把
“看起来相关”的硬干扰排到前面，所以“库里没有”必须由下游 grader / 拒答处理，不能只
靠检索。canary 反馈用例已闭环：政策文档写“灰度”、query 写“金丝雀”，词面缺口用
同义扩展修复后，production Recall@5 从 94.7% 到 100%，MRR 0.868→0.895。

## 架构

```mermaid
flowchart LR
  U[浏览器] --> C[Web<br/>React + Vite]
  C -->|/api| S[API<br/>NestJS]
  S --> PG[(PostgreSQL<br/>用户 / 文档元数据)]
  S --> MG[(MongoDB<br/>文档正文)]
  S --> RD[(Redis<br/>会话缓存)]
  S --> MQ[[RabbitMQ<br/>发布管线]]
  MQ --> P[索引管线]
  P --> ES[(Elasticsearch<br/>kh_document / kh_chunk)]
  P --> NEO[(Neo4j<br/>实体关系)]
  S --> RF[(RustFS<br/>原文件 / 图片)]
  S --> MINERU[MinerU API]
  S --> LLM[LLM / Embedding / Rerank]
  S -. 可选 .-> LF[Langfuse]
```

### 文档状态机

```mermaid
stateDiagram-v2
  [*] --> 草稿
  草稿 --> 待审核: 提交审核
  待审核 --> 已发布: 审核通过
  待审核 --> 草稿: 审核驳回
  草稿 --> 已发布: 直接发布（DOCUMENT_REQUIRE_APPROVAL=false）
  已发布 --> 已归档: 归档
  已归档 --> 已发布: 重新发布
```

- `DOCUMENT_REQUIRE_APPROVAL=true`（默认）时，发布先进入待审核
- 待审核期间禁止修改正文；已发布文档再次提审会先清理索引
- 只有已发布文档会写入检索与图谱索引

### 发布管线

```text
发布文档
   └─ RabbitMQ（3 个 topic exchange）
        ├─ rag.reindex.exchange    → 分块、Embedding → kh_chunk
        ├─ search.index.exchange   → 文档级关键词索引 → kh_document
        └─ kg.graph.exchange       → LLM 抽取实体关系 → Neo4j
```

### 检索与问答

1. 关键词召回与向量召回并行执行
2. RRF（Reciprocal Rank Fusion）融合两路结果
3. rerank 精排并按 `RAG_MIN_SCORE` 过滤
4. Agent 拿到候选后评估是否切题：不切题先改写检索词再查，仍不足才联网兜底

## 技术栈

| 层       | 选型                      | 原因                                           |
| -------- | ------------------------- | ---------------------------------------------- |
| 前端     | React + Vite + Ant Design | 管理台组件完整，构建快                         |
| 服务端   | NestJS + TypeORM          | 模块化、守卫体系适合分层鉴权                   |
| 关系库   | PostgreSQL                | 用户、角色、权限、文档元数据需要事务           |
| 文档库   | MongoDB                   | 长正文结构灵活，与元数据解耦                   |
| 检索     | Elasticsearch 8 + IK      | 关键词与向量检索放在同一引擎，中文分词可定制   |
| 图谱     | Neo4j                     | 实体关系遍历和可视化更自然                     |
| 队列     | RabbitMQ                  | 发布后索引链路解耦，topic 路由便于扩展         |
| 缓存     | Redis                     | 对话短期窗口、验证码                           |
| 对象存储 | RustFS（S3 兼容）         | 原文件与解析图片统一存储，可替换为任意 S3 实现 |
| Agent    | LangChain + AI SDK        | 工具编排与流式输出                             |
| 追踪     | Langfuse / OpenTelemetry  | 可选，缺失时不影响主流程                       |

## 目录结构

```text
knowledge-hub/
├── apps/api/                    # NestJS 服务端
│   ├── src/
│   │   ├── auth/              # JWT、角色/权限守卫
│   │   ├── user/              # 用户、角色、权限
│   │   ├── team/              # 团队与成员
│   │   ├── library/           # 知识库、库级可见性
│   │   ├── document/          # 文档生命周期、审核、解析
│   │   ├── search/            # 文档级关键词检索
│   │   ├── mq/                # RabbitMQ 拓扑与消费者
│   │   ├── pipeline/          # 分块、Embedding、ES 索引、KG 抽取
│   │   ├── ai/                # 混合检索、Agentic RAG、会话记忆、评测
│   │   ├── graph/             # 图谱查询
│   │   ├── storage/           # RustFS
│   │   ├── redis/
│   │   └── observability/
│   ├── init-scripts/          # PostgreSQL 三份 SQL / MongoDB 初始化
│   ├── elasticsearch/         # 带 IK 分词的 ES 镜像
│   └── docker-compose.yml     # 本地基础设施
├── apps/web/                    # React 管理台
│   └── src/
│       ├── api/               # 请求封装与 token 刷新
│       ├── layouts/
│       ├── pages/             # 文档、搜索、问答、图谱、管理台
│       └── components/
├── packages/shared/             # 生成 API 类型 + 跨端常量
├── scripts/                     # 500 行门禁等 CI 辅助
└── .github/workflows/           # CI
```

## 快速开始

### 环境要求

- Node.js 22+（本机用 24）
- pnpm 12+
- Docker Compose v2
- 建议 4 核 8 GiB 以上（Elasticsearch、Neo4j、MongoDB、RabbitMQ 同时运行）

### 1. 安装 workspace 依赖

```bash
pnpm install
```

### 2. 启动基础设施

```bash
cd apps/api
cp .env.example .env
docker compose up -d
# 或回根目录：pnpm infra:up
```

首次启动会拉取 PostgreSQL(pgvector)、MongoDB、Redis、RabbitMQ、Elasticsearch（本地构建，带 IK 分词）、RustFS、Neo4j。

### 3. 启动服务端

```bash
pnpm dev:api
```

服务监听 `http://localhost:3000`；健康检查 `/health`、`/ready`，接口文档 `/docs`、`/openapi.json`。

### 4. 启动前端

```bash
pnpm dev:web
```

浏览器打开 `http://localhost:5173`，开发环境 `/api` 代理到 3000。

### 5. 一键 Docker（可选）

```bash
cp apps/api/.env.example apps/api/.env   # 首次；填模型 Key
pnpm docker:up
```

Web 打开 `http://localhost:8080`，nginx 把 `/api/` 反代到 `api:3000`；API 仍暴露
`http://localhost:3000`。停栈用 `pnpm docker:down`，只校验配置用 `pnpm check:compose`。
app profile 按 fresh volume 设计；已有 volume 先跑 `pnpm --dir apps/api migration:run`。

### 6. API 契约与 CI

- Swagger UI：`http://localhost:3000/docs`；机器可读契约：`/openapi.json`
- 共享类型 / 常量：`packages/shared`
- `pnpm openapi:generate`：生成 `packages/shared/openapi.json` 与 `src/api-types.d.ts`
- `pnpm openapi:check`：CI 检查生成 diff
- `pnpm lint` / `pnpm verify`：根 lint、类型、测试、构建、OpenAPI、500 行门禁

### 7. 验证

```bash
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm openapi:check
pnpm check:file-size
pnpm check:compose
# 或一次跑完：pnpm verify
# 真实栈页面：pnpm test:e2e:bot（需要基础设施 + API + Web）
```

### 本地演示账号

`init-scripts/postgresql/99-dev-seed.sql` 只在本地 Docker 首次启动时执行，创建三个
演示账号，密码均为 `123456`；新环境走 `migration:run` 时只执行 `01-schema.sql` +
`02-bootstrap.sql`，不会创建这些账号：

| 账号       | 角色            | 用途           |
| ---------- | --------------- | -------------- |
| `admin`    | 管理员 + 审核员 | 系统管理、审核 |
| `reviewer` | 审核员          | 文档审核       |
| `user`     | 普通用户        | 文档与检索     |

## 5 分钟演示路径

前置：本地栈已启动（`pnpm infra:up` + `pnpm dev:api` + `pnpm dev:web`），模型 Key
已配置；`99-dev-seed.sql` 已创建本地演示账号。

1. 用 `user` 登录，创建一个文档并上传 PDF / Markdown，确认解析结果。
2. 提交审核，切到 `reviewer` / `admin` 通过；文档进入已发布，等待索引完成。
3. 在搜索页搜标题，确认只返回当前用户可见的库。
4. 在问答页问一个文档内问题，点开引用；再问一个库里没有的问题，确认拒答。
5. 对回答点踩并填写原因；管理员在 `/admin/feedback` 处理并提升为评测用例。
6. 打开 `/admin/observability` 看健康、队列、索引别名和 trace；管理员可再看图谱页。

预期：6 步都能完成；引用能回到文档；拒答不编造；反馈和用例持久化；观测页有数据。

关键页面截图见 [docs/assets](docs/assets/)：登录、首页、知识库、文档、检索、真实问答引用、
反馈处理。

## 必要配置

`.env` 中以下 Key 不配会直接影响功能，建议至少配置前两项：

| 变量                                                                  | 必填     | 作用                        | 缺失时的表现                                         |
| --------------------------------------------------------------------- | -------- | --------------------------- | ---------------------------------------------------- |
| `DASHSCOPE_API_KEY` 或 `EMBEDDING_API_KEY`（可回退 `OPENAI_API_KEY`） | 是       | 文本向量化                  | 三个 Key 都为空时启动失败；填无效值则索引/检索时报错 |
| `OPENAI_API_KEY`                                                      | 是       | RAG 问答、KG 抽取           | 调用问答 / 发布抽取时报错                            |
| `MINERU_API_TOKEN`                                                    | 建议     | PDF / Office / 图片解析     | 上传这些格式时报错，txt / md 不受影响                |
| `RERANK_API_KEY`                                                      | 否       | 检索结果精排                | 回退到 DashScope/OpenAI Key；都未配则跳过重排        |
| `BOCHA_API_KEY`                                                       | 否       | 联网兜底                    | 联网工具返回未配置提示                               |
| `JWT_SECRET`                                                          | 生产必改 | 签发 access / refresh token | 使用默认 dev 值，存在安全风险                        |
| `MEM0_API_KEY`                                                        | 否       | 长期记忆                    | 跳过长期记忆                                         |
| `LANGFUSE_*`                                                          | 否       | 链路追踪与评测上报          | 只打本地日志                                         |
| `MAIL_*`                                                              | 否       | 注册验证邮件                | 需开启邮箱验证时才会用到                             |

完整变量见 [apps/api/.env.example](apps/api/.env.example)。

## 核心代码索引

| 主题           | 位置                                                                         | 说明                                    |
| -------------- | ---------------------------------------------------------------------------- | --------------------------------------- |
| 文档状态与流转 | [document-status.ts](apps/api/src/document/document-status.ts)                 | 状态定义、可发布 / 可编辑 / 可归档规则  |
| 审核流程       | [document-review.service.ts](apps/api/src/document/document-review.service.ts) | 提交审核、通过、驳回、索引清理          |
| 可见性规则     | [library-visibility.ts](apps/api/src/library/library-visibility.ts)            | 库可见性 + 作者只读例外；ES `library_id` 过滤 |
| MQ 拓扑        | [mq.constants.ts](apps/api/src/mq/mq.constants.ts)                             | 3 个交换机、队列与路由键                |
| 发布管线消费者 | [document-pipeline.consumer.ts](apps/api/src/mq/document-pipeline.consumer.ts) | RAG / Search / KG 三路消费              |
| 向量索引       | [vector-index.service.ts](apps/api/src/pipeline/vector-index.service.ts)       | `kh_chunk` 建索引、写入、kNN            |
| 混合检索       | [hybrid-retrieval.service.ts](apps/api/src/ai/hybrid-retrieval.service.ts)     | 双路召回、RRF、rerank                   |
| Agentic RAG    | [ai-stream.service.ts](apps/api/src/ai/ai-stream.service.ts)                   | 工具定义、Agent 循环、流式输出          |
| 鉴权守卫       | [auth/](apps/api/src/auth/)                                                    | JWT → 角色 → 权限码                     |
| 前端请求层     | [client.ts](apps/web/src/api/client.ts)                                        | baseURL、token 刷新、错误处理           |

## 真实限制

这些是当前实现的真实边界，后续可以逐项补强：

- **单机基础设施**：本地 compose 是单节点；索引重建锁是单实例内存锁，多实例要换 Redis 分布式锁，重建窗口内的新写入需要补索引。
- **refresh token 不可撤销**：无状态签发，改密 / 封禁后旧 token 在有效期内仍可用。
- **权限计算没有缓存**：每次鉴权会多次查询角色与权限；QPS 高时先加缓存。
- **评测样本仍偏小**：policy 22 题 + tech 26 题 + 1 条反馈用例；绝对值看趋势，扩到 50–100 题前不要用单点提升证明优化有效。
- **rerank 延迟**：P95 约 545 ms，是排序质量的代价；演示时要说明。
- **前端存量类型仍手写**：`types.ts` 尚未全量迁到 OpenAPI 生成类型；新增 / 修改接口优先用 `packages/shared`。
- **外部解析依赖**：PDF / Office / 图片解析依赖 MinerU，未配置 Token 时不可用。
- **未接完的模块已隐藏**：收藏 / 通知 / 分享 / 分类 / 广播 / 版本的后端模块仍未注册到 `AppModule`，但对应前端路由已移除，不在演示路径。
- **trace span 未落库**：`telemetry` 模块未注册，`trace_id` 能串消息 / 反馈，但 `kh_chat_trace_span` 没有写入方；观测页的“单轮问答明细”暂时只有消息级摘要，没有完整 span。
- **BOT 不是真实 RAG**：10 条 BOT 跑真实 API / DB / 搜索 / 反馈链路，但问答回答由 fixture 落库，不调真实模型；真实模型只在 `eval:rag` / `eval:ci`。
- **覆盖率不是全平台**：单测行覆盖 10.01%，集中在库可见性、反馈、MQ、alias、健康检查等接缝；CI 不跑 BOT / eval / migration:test。
- **单机 Docker 按 fresh volume 设计**：已有 volume 先跑 `pnpm --dir apps/api migration:run`；容器本身不执行 migration。
- **本地演示配置不是生产配置**：公开注册默认开启、CORS 宽松、演示账号密码为 `123456`；不要直接公网部署。批次 7 的安全 / 运维硬化尚未实施。

## 实现范围

本项目为独立实现；第三方依赖（NestJS、Elasticsearch、Neo4j、RabbitMQ 等）按各自
license 使用。主要实现集中在：

- **库级可见性**：知识库成为唯一可见性边界，文档继承库可见性；ES / Neo4j 查询层统一过滤。
- **反馈闭环**：点赞 / 点踩 → 管理端处理 → 提升为版本化评测用例 → `eval:ci` 回归。
- **评测体系**：BM25 / 向量 / RRF / rerank 四模式消融、硬干扰、断言级忠实度、baseline + 门禁。
- **工程可靠性**：ES 版本索引 + 别名、MQ 幂等 / 重试 / DLQ、TypeORM migration、单机 Docker。
- **工程接缝**：monorepo、OpenAPI 生成类型、五层测试、CI、500 行门禁。

具体决策见 `docs/specs/` 与 `docs/adr/`；提交历史保留了从阶段 A 到阶段 B 的迭代过程。

## 安全说明

- `apps/api/docker-compose.yml` 是本地开发配置，包含管理界面和弱口令，**不要直接用于公网部署**。
- 演示账号来自 `99-dev-seed.sql`，只在本地 Docker 首次启动执行；新环境走 migration 不会创建。
- 公网演示前请修改演示账号密码、更换 `JWT_SECRET`，并关闭 PostgreSQL、MongoDB、Redis、RabbitMQ、Elasticsearch、Neo4j 的宿主机端口映射。
- 当前公开注册、CORS、Swagger 仍是开发配置；公网部署前先做批次 7 的安全 / 运维硬化。
- `apps/api/test-files/` 为本地测试数据，已被 `.gitignore` 排除，不会进入仓库。
- `.env` 已被 `.gitignore` 忽略，请勿提交任何真实密钥。

## 文档

- [当前设计 spec](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md)
- [面试就绪冲刺 spec](docs/specs/2026-12-09-interview-readiness.md)
- [ADR 0001–0007](docs/adr/)
- [评测指南](docs/EVAL.md) / [运行手册](docs/RUNBOOK.md)
- [面试版 walkthrough](docs/project-walkthrough.md)

## 说明

本项目用于内部团队知识库与面试演示；开发过程中使用 Claude Code 作为结对工具，
需求、取舍、验收和提交由作者负责。
