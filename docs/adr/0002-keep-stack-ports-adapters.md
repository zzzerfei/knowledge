# ADR-0002：保留现栈，用端口 / 适配器加 AI 友好接缝

- 状态：已接受
- 日期：2026-12-08
- 相关：[设计 spec](../specs/2026-12-08-ai-friendly-design.md) · [ADR-0001](0001-ai-friendly-refactor.md)

## 背景

现有系统约 27k 行 TypeScript，NestJS + TypeORM + ES + Neo4j + RabbitMQ + React/AntD
已经在跑。AI 友好改造需要测试接缝、契约、迁移和可观测，但不值得为此重写 UI 或运行时。

AI-native 模板的运行时是 Cloudflare Workers + Hono + D1，与旧栈不匹配；模板真正可借的是
流程、测试分层、契约和恢复方式，不是 Workers/D1。

## 决策

保留现有技术栈，只加四类接缝：

1. **端口 / 适配器**：检索、精排、embedding、LLM、索引、队列、trace 定义接口；
   service 依赖接口，测试注入 fake。
2. **纯函数**：RRF、去重、阈值、上下文预算、压缩、指标、ACL 条件构造。
3. **契约**：OpenAPI 作为前后端单一真源（见 ADR-0003）。
4. **运维接口**：`/health`、索引 alias、reindex / rollback、MQ retry / DLQ、migration。

只改接缝涉及的模块；不顺手重构 30k 行平台。

## 后果

- 正面：保留已有检索、Agent 循环、UI 和评测；每一批改动都有测试与评测安全网。
- 负面：第一周速度看起来变慢；旧代码债仍在，只覆盖本次接缝。
- 负面：端口会增加一层间接性，简单场景不要为了“架构好看”硬抽。

## 备选

- **迁移到 Workers/Hono/D1**：拒绝。D1 是 SQLite，撑不起 ES 的 BM25 + dense_vector；
  Workers 也跑不了 ES / Neo4j / RabbitMQ。成本是重写，不是改造。
- **全面 clean architecture 重构**：拒绝。范围不可控，且不直接服务作品集主线。
- **不加接缝，直接改业务**：拒绝。没有测试和评测，改了无法证明正确。
