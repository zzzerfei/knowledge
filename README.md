# knowledge-hub

一个面向团队的知识库中台：文档从上传、审核、发布，到全文检索、混合检索、Agentic RAG 问答、知识图谱，形成一条完整的知识生产与消费链路。

前端 React 管理台与服务端 NestJS API 同仓库维护：`apps/web` + `apps/api` +
`packages/shared`。

## 功能概览

- **文档生命周期**：草稿 / 待审核 / 已发布 / 已归档，发布支持可选的审核流程
- **异步发布管线**：文档发布后经 RabbitMQ 分发到三条索引链路
  - RAG 分块 + 向量化 → Elasticsearch 别名 `kh_chunk`（版本索引 `_vN`）
  - 文档级关键词索引 → Elasticsearch 别名 `kh_document`（版本索引 `_vN`）
  - 实体关系抽取 → Neo4j 知识图谱
- **混合检索**：BM25 关键词召回 + 向量 kNN 召回 → RRF 融合 → rerank 精排
- **Agentic RAG**：模型自主调用 `retrieve_knowledge` / `retrieve_graph` / `rewrite_query` / `web_search`，检索不足时改写再查，仍不足才联网
- **对话记忆**：Redis 短期热窗口 + PostgreSQL 持久化，可选接入 Mem0 长期记忆
- **权限与可见性**：JWT → 角色 → 权限码 → 资源归属四层校验；普通用户可见「本人创建 ∪ 已发布且公开 ∪ 已发布且同团队」，管理员 / 审核员不受限，过滤条件下沉到 Elasticsearch / Neo4j 查询层
- **文件解析**：PDF / Word / PPT / Excel / 图片经 MinerU 转为 Markdown，图片回传 RustFS；txt / md 本地直读
- **可观测与评测**：可选接入 Langfuse / OpenTelemetry，内置 RAG 离线评测脚本

## 设计与评测

当前分支已完成阶段 A + 阶段 B 批次 4–6e：`tsc` 0、113 单测 / 38 e2e、BOT-1…10
全部通过本机真实栈；单机 Docker 可一键起应用 + 基础设施。当前设计与进度以
[内部团队知识库 v2](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md) 为准：

- [内部团队知识库 A/B 两阶段（当前）](docs/specs/2026-12-07-internal-kb-ai-friendly-v2.md)
- [AI 友好设计（作品集版，部分目标已被取代）](docs/specs/2026-12-08-ai-friendly-design.md)
- [ADR 0001–0007](docs/adr/)
- [评测指南](docs/EVAL.md) / [运行手册](docs/RUNBOOK.md)

## 架构

```mermaid
flowchart LR
  U[浏览器] --> C[client<br/>React + Vite]
  C -->|/api| S[server<br/>NestJS]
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
│   │   ├── document/          # 文档生命周期、审核、解析
│   │   ├── search/            # 文档级关键词检索
│   │   ├── mq/                # RabbitMQ 拓扑与消费者
│   │   ├── pipeline/          # 分块、Embedding、ES 索引、KG 抽取
│   │   ├── ai/                # 混合检索、Agentic RAG、会话记忆、评测
│   │   ├── graph/             # 图谱查询
│   │   ├── storage/           # RustFS
│   │   ├── redis/
│   │   └── observability/
│   ├── init-scripts/          # PostgreSQL / MongoDB 初始化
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

- Node.js 24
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

## 演示流程

建议按下面的顺序演示，覆盖核心链路：

1. 用 `user` 登录，创建文档并上传一个 PDF，查看 MinerU 解析出的 Markdown 与图片
2. 提交审核，切换到 `reviewer` 或 `admin` 审核通过
3. 文档进入已发布状态，等待发布管线完成分块、向量索引与图谱抽取
4. 在搜索页执行关键词检索，确认只返回当前用户可见的文档
5. 在问答页提问，观察 `retrieve_knowledge` / `retrieve_graph` 的评估、改写与引用来源
6. 打开图谱页，查看实体与关系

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
| 可见性规则     | [document-access.ts](apps/api/src/document/document-access.ts)                 | 公开 ∪ 团队 ∪ 本人；ES / Neo4j 过滤条件 |
| MQ 拓扑        | [mq.constants.ts](apps/api/src/mq/mq.constants.ts)                             | 3 个交换机、队列与路由键                |
| 发布管线消费者 | [document-pipeline.consumer.ts](apps/api/src/mq/document-pipeline.consumer.ts) | RAG / Search / KG 三路消费              |
| 向量索引       | [vector-index.service.ts](apps/api/src/pipeline/vector-index.service.ts)       | `kh_chunk` 建索引、写入、kNN            |
| 混合检索       | [hybrid-retrieval.service.ts](apps/api/src/ai/hybrid-retrieval.service.ts)     | 双路召回、RRF、rerank                   |
| Agentic RAG    | [ai-stream.service.ts](apps/api/src/ai/ai-stream.service.ts)                   | 工具定义、Agent 循环、流式输出          |
| 鉴权守卫       | [auth/](apps/api/src/auth/)                                                    | JWT → 角色 → 权限码                     |
| 前端请求层     | [client.ts](apps/web/src/api/client.ts)                                        | baseURL、token 刷新、错误处理           |

## 已知限制

这些是当前实现的真实边界，后续可以逐项补强：

- **没有版本化数据库迁移**：TypeORM `synchronize: false`，仅靠 `init-scripts` 建表；表结构变更需要手工迁移
- **MQ 没有重试与死信队列**：消费失败时 `nack` 不重回队列，索引任务会丢失
- **权限计算没有缓存**：每次鉴权会查询用户角色与权限，QPS 高时会成为瓶颈
- **refresh token 不可撤销**：无状态签发，改密或封禁后旧 token 在有效期内仍可用
- **前端存量类型仍手写**：`types.ts` 尚未全量迁到 OpenAPI 生成类型；新增 / 修改接口优先用 `packages/shared`
- **评测 baseline 已更新**：`eval:rag` / `eval:retrieval` / `eval:ci` 已接入；生成新 baseline 前先跑 `eval:clean -- --apply`，避免 BOT 数据成为干扰项
- **新模块未全部接完**：library / observability 已注册；telemetry / social 等仍可能没有对应表
- **部分前端页面缺少后端接口**：收藏、通知、分享、分类、广播等页面尚未配套服务端实现
- **外部解析依赖**：PDF / Office / 图片解析依赖 MinerU，未配置 Token 时不可用
- **单机基础设施**：本地 compose 为单节点，不具备生产级高可用

## 安全说明

- `apps/api/docker-compose.yml` 是本地开发配置，包含管理界面和弱口令，**不要直接用于公网部署**
- 公网演示前请修改预置账号密码、更换 `JWT_SECRET`，并关闭 PostgreSQL、MongoDB、Redis、RabbitMQ、Elasticsearch、Neo4j 的宿主机端口映射
- `apps/api/test-files/` 为本地测试数据，已被 `.gitignore` 排除，不会进入仓库
- `.env` 已被 `.gitignore` 忽略，请勿提交任何真实密钥

## 说明

本项目在开源知识库项目基础上做了整理与二次开发，用于内部团队知识库。
