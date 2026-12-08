# 运行手册（RUNBOOK）

> 面向本地开发与演示。设计背景见 [AI 友好设计](specs/2026-12-08-ai-friendly-design.md)。
> Phase 1 已恢复绿色；标了 **Phase 2** 的命令（migration / alias / DLQ）还没接好。

## 1. 状态

| 能力 | 当前 | 目标 |
| --- | --- | --- |
| 本地基础设施 | `docker compose up -d` 可用 | 保留 |
| 健康检查 | `GET /health` 可用（存活探针） | Phase 2：依赖健康检查 |
| 数据库迁移 | `init-scripts` 建表；`synchronize: false` | Phase 2：TypeORM migration |
| 索引重建 | `scripts/reindex.ts` 可用 | Phase 2：alias + 版本索引 |
| MQ 重试 / DLQ | 无；失败会丢任务 | Phase 2：幂等 + 3 次重试 + DLQ |
| 检索评测 | `eval:rag` / `eval:retrieval` / `eval:ci` 可用（需基础设施） | Phase 2：重跑 baseline |
| trace | Langfuse 可选 | Phase 2：`trace_id` 贯穿 |
| MCP | 无 | Phase 4：可选只读薄端点 |

## 2. 本地启动

### 2.1 环境要求

- Node.js 22
- pnpm 9+
- Docker Compose v2
- 建议 4 核 8 GiB 以上（ES / Neo4j / MongoDB / RabbitMQ 同时跑）

### 2.2 启动基础设施

```bash
cd server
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

### 2.5 预置账号

`apps/api/init-scripts/postgresql/init.sql`：

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| `admin` | `123456` | 管理员 + 审核员 |
| `reviewer` | `123456` | 审核员 |
| `user` | `123456` | 普通用户 |

## 3. 停止与重置

```bash
cd server
docker compose down          # 停止，保留数据
docker compose down -v       # 危险：删除所有卷和本地数据
```

`down -v` 会清空 PostgreSQL / MongoDB / ES / Neo4j / RabbitMQ 数据，只在确认要重置时使用。

## 4. 数据库迁移

### 4.1 当前

- `synchronize: false`；表结构由 `apps/api/init-scripts/` 初始化。
- 新增字段 / 表必须先写 SQL 或 migration，不能依赖 `synchronize`。

### 4.2 Phase 2 接入后

```bash
pnpm --dir apps/api migration:run
pnpm --dir apps/api migration:revert
pnpm --dir apps/api migration:show
```

规则：

- 新表 / 新字段一律走 migration。
- 迁移顺序：expand（加字段 / 表）→ 回填 → contract（删旧字段）。
- 回滚前先备份；不要在有写入时直接 revert。

## 5. 索引重建

### 5.1 当前：直接重建

```bash
cd server
pnpm exec ts-node -O '{"module":"commonjs","moduleResolution":"node"}' \
  -r tsconfig-paths/register scripts/reindex.ts rag
```

可选目标：`rag` / `search` / `kg` / `all`。

注意：当前是固定索引 `kh_chunk`，重建会先删文档旧块再写；中途失败可能得到半新半旧索引。
演示前先确认 `docker compose ps` 和 ES 健康。

### 5.2 Phase 2：alias + 版本

```bash
# 设计目标，脚本 Phase 2 接入
pnpm --dir apps/api reindex --target=rag --version=v2
pnpm --dir apps/api reindex:switch --version=v2
pnpm --dir apps/api reindex:rollback --version=v1
```

流程：

1. 创建 `kh_chunk_vN`。
2. 全量写入。
3. 校验文档数 / chunk 数 / 抽样命中。
4. 切 alias `kh_chunk` → `kh_chunk_vN`。
5. 保留旧版本一个周期，再清理。

失败不切 alias；旧索引继续服务。

## 6. MQ 与 DLQ

### 6.1 当前

- RabbitMQ 管理台：`http://localhost:15672`（guest / guest）。
- 发布后三路 exchange：`rag.reindex.exchange`、`search.index.exchange`、`kg.graph.exchange`。
- 消费失败时 `nack` 不重回队列，任务会丢；用 `scripts/reindex.ts` 补偿。

### 6.2 Phase 2 接入后

- 每个业务队列配 `.dlq`。
- 失败重试 3 次（指数退避），仍失败进 DLQ。
- 重放：

```bash
pnpm --dir apps/api dlq:replay --queue=rag.reindex.queue
```

- 幂等键：`messageId` / `documentId + revision + pipeline`。

## 7. 评测

### 7.1 当前

```bash
pnpm --dir apps/api eval:rag
```

### 7.2 已接入命令

```bash
pnpm --dir apps/api eval:retrieval
pnpm --dir apps/api eval:ci
pnpm --dir apps/api eval:ci -- --suite=all
pnpm --dir apps/api eval:ci -- --update   # 确认口径后更新 baseline
```

评测需要真实 Postgres / ES / 模型 Key；不要放进普通 CI。详见 [EVAL.md](EVAL.md)。

## 8. 观测与日志

- Langfuse：配置 `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_BASE_URL`；
  不配则只打本地日志。
- 服务端日志：`pnpm --dir apps/api start:dev` 前台输出。
- 基础设施日志：

```bash
cd server
docker compose logs -f es
docker compose logs -f rabbitmq
docker compose logs -f neo4j
```

- Phase 2 之后：每个请求带 `trace_id`；检索 / rerank / grader / 生成各一个 span。

## 9. 常见故障

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 检索无结果 / 写入跳过 | ES 未启动或不可用 | `docker compose ps`；`curl localhost:9200`；看 `docker compose logs es` |
| PDF / Office 上传失败 | `MINERU_API_TOKEN` 未配 | 配置 Token；txt / md 不受影响 |
| embedding / 问答报错 | 模型 Key 未配或无效 | 检查 `DASHSCOPE_API_KEY` / `OPENAI_API_KEY` / `EMBEDDING_API_KEY` |
| 启动报缺表 | `init-scripts` 未执行 / migration 未跑 | 重建本地库或跑 migration |
| 端口冲突 | 3000 / 5173 / 5432 等被占用 | 改 `.env` 或 compose 端口 |
| 前端请求 401 | token 过期 / 未登录 | 重新登录；检查 `JWT_SECRET` 是否改过 |
| MQ 有消息但索引没更新 | consumer 失败且未重试 | 看 RabbitMQ 管理台；跑 `scripts/reindex.ts` 补偿 |

## 10. 回滚

### 10.1 代码

```bash
git log --oneline -5
git revert <sha>
```

不要 `git reset --hard` 掉未提交的 163 个文件；先确认哪些是待接完的资产。

### 10.2 数据库

- Phase 2 后：`pnpm --dir apps/api migration:revert`。
- 回滚前备份；expand → migrate → contract，避免一次性破坏性变更。

### 10.3 索引

- Phase 2 后：alias 切回旧版本。
- 当前：用 `scripts/reindex.ts` 重建；失败时先停写入，再重建。

## 11. 安全

- 不提交 `.env`、API Key、模型 Key。
- 不在日志里打印 secret。
- `docker compose down -v` 会删数据，执行前确认。
- 本地默认密码只用于开发，不要带到线上。
