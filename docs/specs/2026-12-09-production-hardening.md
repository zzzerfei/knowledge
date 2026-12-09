# 上线前安全与部署硬化（批次 7）

- 状态：待 review
- 日期：2026-12-09
- 分支：`feature/ai-friendly-refactor`
- 定位：**本地 Mac 优先**；不部署服务器、不做公网 HTTPS
- 前置：阶段 A + 阶段 B 批次 4–6e 已完成并提交

## 问题陈述

当前知识库已经能跑完整主链路，但安全姿态仍是“演示环境”：

- `init.sql` 同时包含表结构和 `admin / reviewer / user` 测试账号，migration 基线会把弱口令账号带进新库。
- `JWT_SECRET` 有弱默认值；CORS 允许任意 origin 带 credentials；注册接口默认开放。
- 基础设施 compose 把 PostgreSQL / MongoDB / Redis / RabbitMQ / ES / Neo4j 全部映射到宿主机端口。
- 没有 Helmet、登录失败限流、指标端点、健康检查脚本、日志轮转和备份 / 恢复脚本。
- 登录页预填了演示账号密码，容易被当成真实默认凭据。

在把团队文档放进去之前，需要先把这些“本地可用”改成“本地安全可用、后续可部署”。

## 解决方案

分两批落地，仍不换栈、不重写 UI：

**7a 安全基线**

- 把数据库初始化拆成 schema、bootstrap 参考数据、dev seed 三层；migration 基线只执行 schema + bootstrap。
- 用环境变量在首次启动时创建管理员；公开注册默认关闭。
- CORS 改成 allowlist；JWT secret、管理密码、CORS 在 `SECURITY_ENFORCE=true` 时启动校验。
- Swagger 可关闭；补 Helmet；登录失败用 Redis 计数限流；登录页去掉预填账号密码。

**7b 运维基线**

- 增加 `/metrics`（Prometheus 文本）和 `ops/healthcheck.sh`。
- Docker 日志加大小 / 份数限制；补 hardened compose，基础设施端口不映射到宿主机。
- 增加 `ops/backup.sh`、`ops/restore.sh`、`ops/restore-drill.sh`，覆盖 PostgreSQL / MongoDB / ES / RustFS。
- 文档补齐本地安全启动、备份、恢复演练和 cron 示例。

## 用户故事

- **US-1** 作为运维，我想要新环境不再自动出现测试账号，以便数据库从第一天就是干净的生产数据。
- **US-2** 作为管理员，我想要用环境变量创建第一个管理员，以便新环境不需要手工改库、也不依赖公开注册。
- **US-3** 作为管理员，我想要默认关闭公开注册，以便内部知识库只有被邀请的人能进入。
- **US-4** 作为运维，我想要 CORS 只允许配置过的前端地址，以便别的站点不能带用户凭证调用接口。
- **US-5** 作为运维，我想要在严格模式下校验 JWT secret、CORS 和管理员密码，以便弱配置启动失败而不是悄悄上线。
- **US-6** 作为运维，我想要能关闭 Swagger，并让响应带上基础安全头，以便减少接口暴露面。
- **US-7** 作为安全负责人，我想要登录失败达到阈值后临时拒绝，以便降低暴力破解风险。
- **US-8** 作为用户，我想要登录页不再预填演示账号密码，以便不把演示凭据当成默认凭据。
- **US-9** 作为运维，我想要一个指标端点和健康检查脚本，以便定时发现依赖 / 队列异常。
- **US-10** 作为运维，我想要 Docker 日志自动轮转、hardened compose 不暴露基础设施端口，以便本地长期运行不撑爆磁盘、不把数据库暴露到局域网。
- **US-11** 作为运维，我想要脚本化的备份和恢复演练，以便确认备份真的能恢复。
- **US-12** 作为开发者，我想要 `.env.example` / `.env.production.example` 和 RUNBOOK 反映真实的安全启动方式，以便不靠口口相传。

## 验收标准

### 7a 安全基线

- **AC-1** `init-scripts/postgresql` 拆成 `01-schema.sql`（表 / 索引 / 列变更）、`02-bootstrap.sql`（角色、权限、默认知识库）、`99-dev-seed.sql`（admin / reviewer / user 测试账号）；migration 基线只执行 schema + bootstrap；新库执行 migration 后没有测试账号，但 RBAC 参考数据和默认知识库存在。〔覆盖 US-1〕
  - **怎么验**：`pnpm --dir apps/api migration:test` 在临时空库执行 6 个 migration，断言 19 张表、角色 / 权限数量、`kh_user` 为空；再用临时 Postgres 容器挂 dev init 目录，确认 demo 账号存在。人工走查三个 SQL 文件没有重复 DDL。

- **AC-2** 设置 `BOOTSTRAP_ADMIN_USERNAME` / `BOOTSTRAP_ADMIN_PASSWORD` 后，应用首次启动创建一个 `ROLE_ADMIN` 用户；已存在管理员时跳过；用户名已存在但不是管理员时拒绝并告警；密码少于 12 位或等于已知弱口令时拒绝启动 / 不创建；日志不输出密码。〔覆盖 US-2〕
  - **怎么验**：后台测试 `AdminBootstrapService` 覆盖首次创建、幂等跳过、用户名冲突、弱密码；本地临时库实测一次环境变量启动后能登录。

- **AC-3** `REGISTRATION_ENABLED` 默认 `false`；关闭时 `POST /auth/register` 返回 403 且不写用户；显式设为 `true` 时恢复原行为。〔覆盖 US-3〕
  - **怎么验**：后台测试 `AuthService` 开关；API 契约测试 403；BOT-11 实际请求一次。

- **AC-4** CORS 读取 `CORS_ORIGINS`（逗号分隔）；只对 allowlist 内的 Origin 返回 `Access-Control-Allow-Origin`，其他 Origin 不返回；无 Origin 的服务端请求不受影响；开发默认允许 `localhost:5173 / 5175 / 8080`。〔覆盖 US-4〕
  - **怎么验**：纯函数测试解析与匹配；BOT-11 用允许 / 禁止两个 Origin 发预检请求检查响应头。

- **AC-5** `SECURITY_ENFORCE=true` 时，启动校验 `JWT_SECRET` 长度 ≥ 32 且不是默认值、`CORS_ORIGINS` 非空；不满足时应用启动失败并给出不含密钥值的错误；默认本地模式不强制，方便现有 `.env` 继续开发。〔覆盖 US-5〕
  - **怎么验**：纯函数测试各失败分支；手工用 `SECURITY_ENFORCE=true` + 弱 secret 启动一次，确认失败。

- **AC-6** `SWAGGER_ENABLED=false` 时 `/docs` 和 `/openapi.json` 返回 404；开发默认开启；API 响应带 Helmet 基础头（至少 `x-content-type-options: nosniff`）。〔覆盖 US-6〕
  - **怎么验**：后台测试 `resolveSwaggerEnabled`；BOT-11 检查组头；手工用硬化 compose 启动确认文档关闭。

- **AC-7** 同一用户名在窗口内连续失败达到 `AUTH_LOGIN_MAX_FAILURES`（默认 10）次后，登录返回 429；成功登录清空计数；Redis 不可用时退化为不阻塞并打 warning；阈值和窗口可用环境变量调整。〔覆盖 US-7〕
  - **怎么验**：后台测试 `AuthService` + fake Redis 覆盖锁定、成功重置、Redis 故障；BOT 不覆盖 429，避免测试账号被锁。

- **AC-8** 登录页用户名 / 密码输入框初始为空，不再显示 `user / 123456` 演示值。〔覆盖 US-8〕
  - **怎么验**：BOT-11 打开 `/login` 断言两个输入框 value 为空。

### 7b 运维基线

- **AC-9** `GET /metrics` 返回 Prometheus 文本，包含 `kh_up`、`kh_ready`、各依赖 `kh_dependency_up{name=...}` 和 RabbitMQ 队列 `kh_queue_ready{queue=...}`；设置 `METRICS_TOKEN` 时要求 `Authorization: Bearer <token>`，否则 401；响应不含密码 / Key。〔覆盖 US-9〕
  - **怎么验**：后台测试指标格式化与 token；API 契约测试 200 / 401；BOT-11 请求一次并检查 `kh_up 1`。

- **AC-10** `ops/healthcheck.sh` 检查 `/ready` 与 `/metrics`，正常退出 0，任一失败退出非 0 并打印时间 / 失败项；Docker 服务配置 `json-file` 日志 `max-size` / `max-file`，避免无限增长。〔覆盖 US-9, US-10〕
  - **怎么验**：本地真实栈运行脚本检查退出码；`docker compose config` 断言 api / web 有 logging 配置；人工走查宿主机日志目录。

- **AC-11** `apps/api/docker-compose.hardened.yml` 覆盖 dev compose：基础设施服务不再发布宿主机端口，API 只绑 `127.0.0.1:3000`，Web 仍为 `8080:80`；`SECURITY_ENFORCE=true`、`SWAGGER_ENABLED=false`、`REGISTRATION_ENABLED=false`；`pnpm check:compose` 能校验两份 compose。〔覆盖 US-10〕
  - **怎么验**：`docker compose -f docker-compose.yml -f docker-compose.hardened.yml --profile app config` 检查端口与环境变量；不用这份配置跑真实服务。

- **AC-12** `ops/backup.sh` 生成本地时间戳目录，包含 PostgreSQL custom dump、MongoDB archive、ES snapshot、RustFS 数据归档；缺任一产物则退出非 0；脚本不打印密码。〔覆盖 US-11〕
  - **怎么验**：本地真实栈跑一次 `ops/backup.sh`，检查四类文件和大小；人工用 `ls -lh` / `file` 验证格式。

- **AC-13** `ops/restore-drill.sh` 从最新备份恢复 PostgreSQL 和 MongoDB 到临时库，比对表数量 / 文档数量后删除临时库；任一步失败退出非 0；`ops/restore.sh` 默认 dry-run，必须 `--yes` 才覆盖目标。〔覆盖 US-11〕
  - **怎么验**：本地跑 `ops/restore-drill.sh`，看到 `pg tables=19`、Mongo 文档数一致、临时库清理完成；`restore.sh` 不带 `--yes` 只打印计划。

- **AC-14** `.env.example` 使用安全默认（注册关闭、Swagger 开发开启、CORS 本地 allowlist、无真实 Key）；新增 `.env.production.example` 以占位符给出严格模式配置；RUNBOOK 补安全启动、备份、恢复演练、日志轮转、指标抓取章节。〔覆盖 US-12〕
  - **怎么验**：人工走查两份 env 示例不含真实 Key / 密码；按 RUNBOOK 从零启动一次 dev 栈和一次 `SECURITY_ENFORCE` 启动失败示例。

## 测试决策

### 接缝

| 层 | 接缝 | 落点 | 说明 |
| --- | --- | --- | --- |
| ① 纯函数 | CORS allowlist、安全配置校验、Swagger 开关、Prometheus 文本 | `apps/api/src/common/security/*.spec.ts`、`apps/api/src/health/metrics.spec.ts` | 不连 Redis / DB，直接断言输出 |
| ② Service | 管理员 bootstrap、注册开关、登录限流、指标采集 | `apps/api/src/admin-bootstrap/*.spec.ts`、`apps/api/src/auth/auth.service.spec.ts`、`apps/api/src/health/metrics.service.spec.ts` | fake EntityManager / fake Redis / fake readiness，不测 SQL 细节 |
| ③ API 契约 | `/auth/register` 403、`/metrics` 200/401 | `apps/api/test/security-contract.e2e-spec.ts` | 用 Nest testing module + fake service，不连基础设施 |
| ④ 迁移 | schema / bootstrap / dev seed 分层 | `apps/api/scripts/test-migrations.ts` | 临时空库跑 migration，断言无测试账号 |
| ⑤ Ops 脚本 | 健康检查、备份、恢复演练 | `ops/*.sh` | 本地真实 Docker 栈运行，脚本自己断言退出码和产物 |
| ⑥ 真实页面 | 登录页空值、注册 403、CORS、Helmet、metrics | `tests/e2e/phase-b-security-bot.spec.ts`（BOT-11） | 真实 API + Web，不调真实模型 |

已有先例：`health.service.spec.ts`（fake 依赖）、`health-contract.e2e-spec.ts`（Supertest）、`phase-a-bot.spec.ts`（Playwright）；沿用同样的 fake 约定。

### 端到端验收用例

- **BOT-11** 〔验证 AC-3, AC-4, AC-6, AC-8, AC-9〕
  - 前置：本地真实栈（API + Web + 基础设施），`REGISTRATION_ENABLED=false`，默认 CORS allowlist。
  - 步骤：1. 打开 `/login`，检查用户名 / 密码输入框 2. 用 `http://localhost:5173` 和 `http://evil.example` 各发一次 `/auth/register` 预检 3. 发一次 `POST /auth/register` 4. 请求 `/metrics` 5. 看响应头。
  - 预期：输入框 value 为空；允许 origin 有 `access-control-allow-origin`，禁止 origin 没有；注册 403；`/metrics` 200 且含 `kh_up 1`；响应有 `x-content-type-options: nosniff`。
  - 截图：登录页空表单、注册 403 响应、metrics 文本。

## 实现决策

- **数据库分层**：`01-schema.sql` 只放 DDL；`02-bootstrap.sql` 放角色 / 权限 / 默认知识库；`99-dev-seed.sql` 放 demo 账号。Docker dev init 按文件名顺序执行三个文件；TypeORM 基线只读前两个。
- **管理员 bootstrap**：应用启动时读取 `BOOTSTRAP_ADMIN_USERNAME` / `BOOTSTRAP_ADMIN_PASSWORD`；只有系统里没有任何管理员时才创建；创建后建议从 `.env` 删除。密码长度 ≥ 12 且不允许 `123456` / `password` 等弱值。
- **安全开关**：`SECURITY_ENFORCE` 默认 false；`.env.production.example` 设为 true。`REGISTRATION_ENABLED` 默认 false。`SWAGGER_ENABLED` 默认在 `NODE_ENV=production` 时为 false，其余 true。
- **CORS**：`CORS_ORIGINS` 逗号分隔；开发默认 `http://localhost:5173,http://localhost:5175,http://localhost:8080`；不再使用 `origin: true`。
- **登录限流**：Redis key `kh:auth:fail:<username>`，失败 `INCR` 并设置 TTL；成功删除；达到阈值返回 429。只限制登录，不引入全局限流依赖。
- **指标**：不引入 Prometheus 客户端依赖，手写文本格式；必含 `kh_up`、`kh_ready`、依赖状态和队列积压。`METRICS_TOKEN` 为空时本地开放，设置后要求 Bearer。
- **日志轮转**：compose 的 `json-file` 驱动统一 `max-size: 10m`、`max-file: 5`，先覆盖 api / web / 数据库 / ES / MQ。
- **备份范围**：PostgreSQL、MongoDB、ES snapshot、RustFS；Neo4j 和 Redis 本期不备份（图谱可选、Redis 是缓存 / 短期记忆），在 RUNBOOK 写明。
- **恢复**：`restore.sh` 默认 dry-run，必须 `--yes`；`restore-drill.sh` 只恢复 PG + Mongo 到临时库，做完即删，避免碰生产数据。
- **硬化 compose**：用 override 的 `!reset []` 清掉基础设施端口；不改变 dev compose 的默认行为。
- **前端**：只移除登录页初始值，不改页面结构。
- **审计日志**：本期不做 `kh_audit_log` 表和管理页；管理操作仍由应用日志记录。后续单独开需求。

### 开发批次

**批次 7a：安全基线**

- Goal：数据库分层、管理员 bootstrap、注册关闭、CORS / JWT / Swagger 硬化、Helmet、登录限流、登录页去预填
- 验收标准：AC-1 ~ AC-8
- 交接物：拆分后的 init SQL、`AdminBootstrapService`、安全配置校验、登录限流、BOT-11、env 示例

**批次 7b：运维基线**

- Goal：指标、健康检查、日志轮转、硬化 compose、备份 / 恢复 / 演练脚本
- 验收标准：AC-9 ~ AC-14
- 交接物：`/metrics`、`ops/healthcheck.sh`、`ops/backup.sh`、`ops/restore.sh`、`ops/restore-drill.sh`、`docker-compose.hardened.yml`、RUNBOOK

## 不在范围内

- 真实服务器部署、域名、HTTPS / Caddy、负载均衡、SLA。
- 异地备份 / S3 上传 / 备份加密；本期只做本机目录 + cron 示例。
- Prometheus + Grafana + Alertmanager 全家桶；本期只出 `/metrics` 和健康检查脚本。
- Neo4j / Redis 备份恢复；图谱可选、Redis 是缓存。
- 管理员操作审计表 / 审计页面。
- SSO / LDAP / 企业微信 / 飞书登录、MFA、密钥轮换。
- 多实例 Redis 分布式重建锁、在线双写。

## 补充说明

- 本地已有数据库不会被回滚或重建；schema / seed 拆分只影响新环境和 migration 测试。
- `SECURITY_ENFORCE=true` 会使弱配置启动失败，这是预期行为；本地日常开发保持 false。
- ES snapshot 需要 ES 容器允许 `path.repo`；脚本会注册 `kh_backup` 仓库，失败时明确报错。
- 备份脚本依赖 Docker 容器名（`knowledge_hub_*`）；换 compose project name 时需要改环境变量。
