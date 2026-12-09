# 运行手册（RUNBOOK）

> 面向本地开发与演示。设计背景见 [AI 友好设计](specs/2026-12-08-ai-friendly-design.md)。
> 索引 alias / 重建 / 回滚、MQ 幂等 / 重试 / DLQ、TypeORM migration 已接好；部署编排待做。

## 1. 状态

| 能力 | 当前 | 目标 |
| --- | --- | --- |
| 本地基础设施 | `docker compose up -d` 可用 | 保留 |
| 应用 Docker | `pnpm docker:up` 起 API + Web + 基础设施；Web :8080 | 服务器部署 / HTTPS |
| 健康检查 | `GET /health` + `GET /ready`（PG / ES / Redis 关键依赖） | 保留 |
| 数据库迁移 | `init-scripts` 三层（schema / bootstrap / dev seed）+ TypeORM `migration:run/revert/show`；`synchronize: false` | 保留 |
| 索引重建 | 别名 `kh_chunk` / `kh_document` + 版本索引；库重建切别名可回滚 | 补多实例锁 / 在线双写 |
| MQ 重试 / DLQ | `messageId` 幂等 + 3 次重试 + `*.dlq` + `dlq:replay` | 多实例消费 / 监控告警 |
| 检索评测 | `eval:rag` / `eval:retrieval` / `eval:ci` 可用；baseline 已更新到 `548fa74` | 扩题 / 持续回归 |
| trace | `trace_id` 贯穿聊天 / 反馈 / 观测 | 保留 |
| MCP | 无 | Phase 4：可选只读薄端点 |

## 2. 本地启动

### 2.1 环境要求

- Node.js 22+
- pnpm 9+
- Docker Compose v2
- 建议 4 核 8 GiB 以上（ES / Neo4j / MongoDB / RabbitMQ 同时跑）

### 2.2 启动基础设施

```bash
cd apps/api
cp .env.example .env
docker compose up -d
docker compose ps
```

端口：

| 服务 | 端口 |
| --- | --- |
| PostgreSQL | 5432 |
| MongoDB | 27017 |
| Redis | 6379 |
| RabbitMQ | 5672（AMQP）/ 15672（管理台） |
| Elasticsearch | 9200 |
| Kibana | 5601 |
| RustFS | 9000（S3）/ 9001（控制台） |
| Neo4j | 7474（浏览器）/ 7687（Bolt） |
| pgAdmin | 8088 |
| mongo-express | 8081 |
| RedisInsight | 5540 |

### 2.3 启动服务端

```bash
# 在仓库根目录安装 workspace 依赖
pnpm install
pnpm dev:api
```

监听 `http://localhost:3000`。健康检查：

```bash
curl http://localhost:3000/health   # 存活
curl http://localhost:3000/ready    # 关键依赖；Neo4j / RabbitMQ 只降级
```

### 2.4 启动前端

```bash
pnpm dev:web
```

浏览器打开 `http://localhost:5173`；`/api` 代理到 `3000`。

### 2.5 一键 Docker（应用 + 基础设施）

```bash
cp apps/api/.env.example apps/api/.env   # 首次；填模型 Key
pnpm docker:up
```

- Web：`http://localhost:8080`，nginx 把 `/api/` 反代到 `api:3000`，SSE 已关缓冲。
- API：`http://localhost:3000`，直接访问健康检查 / Swagger。
- 停栈：`pnpm docker:down`；数据卷保留。
- 只校验配置不启动：`pnpm check:compose`。

应用镜像用 `apps/api/Dockerfile` / `apps/web/Dockerfile` 构建；API 运行时连
compose 内的 `postgres` / `mongodb` / `redis` / `rabbitmq` / `es` / `rustfs`。
`RUSTFS_PUBLIC_URL` 仍是宿主机地址，浏览器上传/预览要能访问 `localhost:9100`。

### 2.6 本地演示账号

`apps/api/init-scripts/postgresql/99-dev-seed.sql`（仅本地 Docker 首次启动执行）：

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| `admin` | `123456` | 管理员 + 审核员 |
| `reviewer` | `123456` | 审核员 |
| `user` | `123456` | 普通用户 |

新环境走 `migration:run` 时只执行 `01-schema.sql` + `02-bootstrap.sql`，不会创建这些账号。

## 3. 停止与重置

```bash
cd apps/api
docker compose down          # 停止，保留数据
docker compose down -v       # 危险：删除所有卷和本地数据
```

`down -v` 会清空 PostgreSQL / MongoDB / ES / Neo4j / RabbitMQ 数据，只在确认要重置时使用。

## 4. 数据库迁移

### 4.1 两个入口

- 全新环境：Docker 首次启动会按文件名顺序执行
  `apps/api/init-scripts/postgresql/` 下的 `01-schema.sql`、`02-bootstrap.sql`、
  `99-dev-seed.sql`；也可以只跑 `migration:run`，基线 migration 只执行
  `01-schema.sql` + `02-bootstrap.sql`，不创建 demo 账号。
- 旧环境升级：`migration:run`；存量 5 个 SQL migration 已纳入流程。
- `synchronize: false`，应用启动不会自动改表。

### 4.2 命令

```bash
pnpm --dir apps/api migration:show    # [X] 已执行 / [ ] 待执行
pnpm --dir apps/api migration:run
pnpm --dir apps/api migration:revert  # 只回滚最后一个
pnpm --dir apps/api migration:test    # 临时空库跑 run / revert / 重跑，需要本地 PG
```

`migration:test` 会创建 `kh_migration_test` 临时库，验证空库 6 个 migration、19 张业务表、
新库 `kh_user` 为空、3 个角色 / 19 个权限 / 1 个默认知识库，全部 revert 后重跑，最后删库。

### 4.3 规则

- 新表 / 新字段一律新增 migration，同时更新 `01-schema.sql`（DDL）和必要的
  `02-bootstrap.sql`（参考数据），保持两边结构一致；`99-dev-seed.sql` 只放本地演示
  数据，不放进 migration。
- 迁移顺序：expand（加字段 / 表）→ 回填 → contract（删旧字段）。
- `migration:revert` 到基线会清空全部业务表；只在空库 / 测试库执行，生产必须先备份。
- 不要在有写入时直接 revert。

## 5. 索引重建

### 5.1 当前：别名 + 版本索引

- 读写只走别名 `kh_chunk` / `kh_document`，实际指向 `kh_chunk_vN` / `kh_document_vN`。
- 管理员在 `/libraries` 点「重建索引」：后台创建新版本、复制当前数据、重写该库文档，
  全部成功后原子切别名；任一文档失败则删除新版本，旧别名继续服务。
- 重建是串行的（单实例内存锁）；状态在库卡片和 `/admin/observability` 可见。
- 切换后只保留当前版本和上一版；回滚入口在 `/admin/observability`。

### 5.2 旧 concrete 索引迁移（一次性）

已有固定索引 `kh_chunk` / `kh_document` 的环境，先停 API 写入，再执行：

```bash
pnpm --dir apps/api es:aliases:migrate
```

它会：

1. 复制旧数据到 `kh_chunk_v0` / `kh_chunk_v1`（`kh_document` 同理）。
2. 删除旧 concrete 索引。
3. 建别名指向 `_v1`，保留 `_v0` 供回滚。

校验：

```bash
curl -s 'http://localhost:9200/_cat/aliases/kh_*?v'
curl -s 'http://localhost:9200/kh_chunk/_count'
curl -s 'http://localhost:9200/kh_document/_count'
```

### 5.3 回滚

- 页面：`/admin/observability` → 别名区域「回滚别名」。
- 接口：`POST /admin/observability/aliases/rollback`，body `{ "target": "both" }`
  （可选 `chunk` / `document`）。
- 回滚只切到比当前更旧的版本；重复回滚会继续往前退，确认后再操作。

### 5.4 全量补索引（维护工具）

`scripts/reindex.ts` 仍可用，但它原地写当前别名，不是原子重建：

```bash
pnpm --dir apps/api exec ts-node -O '{"module":"commonjs","moduleResolution":"node"}' \
  -r tsconfig-paths/register scripts/reindex.ts rag
```

可选目标：`rag` / `search` / `kg` / `all`。演示前先确认 `docker compose ps` 和 ES 健康。

## 6. MQ 与 DLQ

### 6.1 拓扑

- RabbitMQ 管理台：`http://localhost:15672`（guest / guest）。
- 发布后三路 exchange：`rag.reindex.exchange`、`search.index.exchange`、`kg.graph.exchange`。
- 业务队列：`kh.rag.reindex.queue`、`kh.search.index.queue`、`kh.kg.graph.queue`。
- 死信交换机 `kh.dlx`（direct），每个业务队列对应 `<queue>.dlq`。

### 6.2 消费行为

- 消息 payload 带 `messageId`，同时写入 AMQP `messageId` 属性。
- 消费者幂等：Redis `SET NX` 抢占 `kh:mq:done:<queue>:<messageId>`；成功后标记
  `done`（默认 7 天），失败释放，允许重试。
- 崩溃后 RabbitMQ 带 `redelivered` 重投，可接管残留的 `processing` 标记。
- 失败重试 3 次（500 / 1000 / 2000ms 指数退避），仍失败写入对应 DLQ。
- DLQ envelope 保留来源 exchange / routingKey / payload / 错误 / 尝试次数。
- 系统状态页会显示 DLQ 积压；有积压时诊断结论直接提示重放。

可调环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MQ_MAX_RETRIES` | 3 | 首次失败后的重试次数 |
| `MQ_RETRY_BACKOFF_MS` | 500 | 退避起点 |
| `MQ_IDEMPOTENCY_TTL_SECONDS` | 604800 | done 标记保留时间 |
| `MQ_PROCESSING_TTL_SECONDS` | 600 | 处理中抢占标记过期时间 |

### 6.3 重放

```bash
pnpm --dir apps/api dlq:replay -- --queue=all
pnpm --dir apps/api dlq:replay -- --queue=rag --limit=100
```

`--queue` 支持 `all` / `rag` / `search` / `kg` 或完整队列名。重放会按原 exchange /
routingKey 投回业务队列；如果根因未修复，消息会再次失败并回到 DLQ。重放后结合
`scripts/reindex.ts` 或库重建补偿。

发布时 MQ 不可用只记日志、不回滚文档状态；用重建脚本补偿。

## 7. 评测

### 7.1 命令

```bash
pnpm --dir apps/api eval:rag
pnpm --dir apps/api eval:retrieval
pnpm --dir apps/api eval:ci                  # 默认检索门禁
pnpm --dir apps/api eval:ci -- --suite=all   # 检索 + 端到端
pnpm --dir apps/api eval:ci -- --update      # 确认口径后更新 baseline
pnpm --dir apps/api eval:cases:export        # 反馈用例 → 版本化 JSON
```

### 7.2 生成 baseline 前

```bash
pnpm --dir apps/api eval:clean               # 先看会清哪些 BOT 文档
pnpm --dir apps/api eval:clean -- --apply
```

BOT / 演示数据会成为检索干扰项；清理后再跑 `eval:ci -- --update`。
当前 baseline 为 `548fa74`，policy `retrieval-v2+feedback-1`、tech `retrieval-tech-v1`，
两套 `eval:ci` 均 PASS。

评测需要真实 Postgres / ES / 模型 Key；不要放进普通 CI。详见 [EVAL.md](EVAL.md)。

## 8. 观测与日志

- Langfuse：配置 `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_BASE_URL`；
  不配则只打本地日志。
- 服务端日志：`pnpm --dir apps/api start:dev` 前台输出。
- 基础设施日志：

```bash
cd apps/api
docker compose logs -f es
docker compose logs -f rabbitmq
docker compose logs -f neo4j
```

- 每个聊天请求带 `trace_id`；检索 / rerank / grader / 生成各一个 span。

## 9. 常见故障

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 检索无结果 / 写入跳过 | ES 未启动或不可用 | `docker compose ps`；`curl localhost:9200`；看 `docker compose logs es` |
| PDF / Office 上传失败 | `MINERU_API_TOKEN` 未配 | 配置 Token；txt / md 不受影响 |
| embedding / 问答报错 | 模型 Key 未配或无效 | 检查 `DASHSCOPE_API_KEY` / `OPENAI_API_KEY` / `EMBEDDING_API_KEY` |
| 启动报缺表 | `init-scripts` 未执行 / migration 未跑 | 重建本地库或跑 migration |
| 端口冲突 | 3000 / 5173 / 5432 等被占用 | 改 `.env` 或 compose 端口 |
| 前端请求 401 | token 过期 / 未登录 | 重新登录；检查 `JWT_SECRET` 是否改过 |
| MQ 有消息但索引没更新 | consumer 失败 / 重试耗尽 | 看系统状态页 DLQ 积压；`dlq:replay` 重放，再跑 `scripts/reindex.ts` 或库重建补偿 |
| 库重建一直失败 | 旧 concrete 索引未迁移 / ES 不可用 | 停 API 跑 `es:aliases:migrate`；看 `es` 容器日志和 `/admin/observability` |
| 重建后搜索少了刚发布的文档 | 重建窗口内的新写入不在新版本 | 重建完成后对该文档补索引 / 再重建一次 |

## 10. 回滚

### 10.1 代码

```bash
git log --oneline -5
git revert <sha>
```

工作区应保持干净；`git status` 有未提交文件时先确认归属，不要 `git reset --hard` 掉未提交的改动。

### 10.2 数据库

- `pnpm --dir apps/api migration:revert` 回滚最后一个 migration。
- 回滚前备份；expand → migrate → contract，避免一次性破坏性变更。
- 回滚到基线会清空业务表，仅空库 / 测试库可做。

### 10.3 索引

- 重建切别名后发现问题：`/admin/observability` 点「回滚别名」，或
  `POST /admin/observability/aliases/rollback`；旧版本保留一份。
- 回滚后确认搜索 / 问答命中，再排查新版本原因；必要时重新重建。
- 全量补索引用 `scripts/reindex.ts`；它会原地写当前别名，失败时先停写入再重跑。

## 11. 安全

- 不提交 `.env`、API Key、模型 Key。
- 不在日志里打印 secret。
- `docker compose down -v` 会删数据，执行前确认。
- 本地默认密码只用于开发，不要带到线上。
