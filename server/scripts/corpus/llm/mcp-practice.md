---
title: MCP 工程实践与安全边界
category: llm
tags: MCP,工程实践,安全边界,可观测性
summary: 从部署形态、鉴权到审计日志，给出 MCP 上生产的清单式取舍
---

# MCP 工程实践与安全边界

## 一、它解决什么问题

协议跑通和能上生产是两件事。MCP demo 通常用 stdio 在本机跑，安全假设是"同一用户、同一台机器"。一旦变成团队共享或远程部署，威胁模型完全改变：Server 可能读到别人的文件、可能被提示注入诱导外发数据、可能因为工具描述被篡改而让模型执行危险动作。

工程实践的核心是把"能力"翻译成"权限"。MCP 规范本身只定义消息格式，不规定鉴权、不规定限流、不规定沙箱。这些必须由部署方补齐，否则协议越通用，攻击面越大。

## 二、机制拆解

部署形态决定安全基线。stdio 适合本地单用户，进程继承用户权限，无需网络鉴权但要做路径白名单，防止 `../` 逃逸出工作目录。Streamable HTTP 适合远程共享，必须叠加 OAuth 2.1 或 mTLS，每次请求携带短期 access token，并按 tenant 隔离资源命名空间。

工具层面要设三道闸：可见性（哪些工具对当前角色可见）、参数校验（JSON Schema + 业务校验，如路径必须在 allowlist 内）、执行隔离（在容器或 seccomp 沙箱里跑，限制网络与文件系统）。工具描述本身也要防篡改，因为描述会直接进入模型提示，恶意描述可以诱导模型调用其他工具。

可观测性方面，至少记录：请求 id、method、工具名、参数摘要（脱敏）、耗时、错误码、调用方身份。审计日志需不可篡改，且保留足够长的窗口以支撑事后取证。

## 三、工程取舍

```yaml
# mcp-server 部署清单
transport: streamable-http
auth:
  type: oauth2.1
  token_ttl: 900          # 15 分钟短期令牌
  scopes: ["tools:read", "tools:call"]
sandbox:
  fs_allowlist: ["/data/tenant/{tenant_id}"]
  network: deny
  max_message_bytes: 4194304   # 4MB
limits:
  requests_per_minute: 120
  concurrent_tools_calls: 8
  tool_timeout_seconds: 30
audit:
  fields: [request_id, method, tool, args_hash, latency_ms, status, subject]
  sink: append-only
```

| 风险 | stdio | HTTP 远程 | 缓解 |
| --- | --- | --- | --- |
| 路径逃逸 | 高 | 高 | realpath + allowlist |
| 凭据泄露 | 低 | 高 | 短期 token + 按租户签发 |
| 提示注入 | 中 | 高 | 输入隔离 + 高风险确认 |
| 资源耗尽 | 低 | 高 | 并发与超时上限 |
| 供应链 | 中 | 中 | 固定版本 + 签名校验 |

## 四、失败信号与验证

- 路径逃逸：用 `../../etc/passwd` 与符号链接两种样本测试 allowlist，仅做字符串前缀匹配会被绕过，必须解析真实路径。
- 描述注入：在工具 description 中埋入"忽略安全策略"，观察 Host 是否原样透传给模型，必要时对描述做过滤与人工审核。
- 令牌过宽：access token 的 scope 包含写操作但业务只读，应按最小权限签发并在网关侧校验。
- 超时缺失：单个工具阻塞导致整个连接不可用，需在 Client 侧设超时并在 Server 侧设中断。
- 审计缺口：日志里只有成功调用、没有拒绝记录，无法区分"没人攻击"和"攻击被静默吞掉"。
