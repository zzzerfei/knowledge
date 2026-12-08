# Knowledge Hub

一个面向团队内部的知识库应用：文档上传、审核发布、混合检索、引用问答、图谱与评测。
本文件只定义词汇，不含实现细节。

## Language

**知识库（Library）**:
文档的权限与组织边界；成员按知识库获得查看或编辑权限；一个库可以关联多个团队。
_Avoid_: 空间、目录

**文档（Document）**:
可编辑、可发布、可检索的知识单元。
_Avoid_: 文章、资料

**分块（Chunk）**:
文档进入检索索引后的最小引用单元。
_Avoid_: 切片、段落

**发布（Publish）**:
文档进入检索索引的状态；只有已发布文档可被检索和问答。
_Avoid_: 上线、审核通过

**可见性（Visibility）**:
谁可以看到某个知识库的规则；文档继承所属库的可见性，不再逐篇授权。
_Avoid_: 权限、逐篇 ACL

**混合检索（Hybrid Retrieval）**:
关键词召回与向量召回合并后的检索方式。
_Avoid_: 双路搜索、组合检索

**精排（Rerank）**:
对召回结果做二次排序的步骤。
_Avoid_: 重排、排序

**引用（Citation）**:
回答中指向某个检索分块的出处。
_Avoid_: 来源、参考

**拒答（Refusal）**:
证据不足时明确说“知识库中没有足够信息”，而不是生成答案。
_Avoid_: 失败、空回答

**索引版本（Revision）**:
一次文档内容对应的索引代次；用于区分新旧分块。
_Avoid_: 版本号、index version

**工具 RBAC**:
网关对“某个 Key 或角色能否调用某个工具”的授权。
_Avoid_: 工具权限、文档权限

**库级可见性（Library Visibility）**:
文档继承所属知识库的可见性；作者保留只读自己文档的窄例外，写 / 管理仍看库权限。
_Avoid_: 文档 ACL、逐篇权限

**有界 Agent（Bounded Agent）**:
在固定步数、工具次数、超时和预算内完成一次问答的单 Agent。
_Avoid_: 自主 Agent、多 Agent

**trace_id**:
贯穿一次调用链路的关联标识，用于把 Agent、网关审计和知识库 trace 对上。
_Avoid_: request id、span id

**Grader**:
判断检索到的资料是否足以回答问题的检查；回答“够不够”，不是“像不像”。
_Avoid_: rerank、相似度

**接缝（Seam）**:
为了让改动可测试、可替换而定义的稳定边界；本次指端口、纯函数、OpenAPI 契约和运维接口。
_Avoid_: 抽象层、封装

**端口（Port）**:
service 依赖的外部能力接口（检索、精排、embedding、LLM、索引、队列、trace）；
测试注入 fake 实现。
_Avoid_: 适配器、插件

**索引别名（Index Alias）**:
`kh_chunk` / `kh_document` 指向具体版本索引（如 `kh_chunk_v2`）；重建时切别名，可回滚。
_Avoid_: 索引名、索引版本（两者不是一回事）

**评测基线（Eval Baseline）**:
在固定数据集、配置和模型版本下测得的一组指标；用于回归比较。
_Avoid_: 分数、benchmark

**回归门禁（Eval Gate）**:
比较当前指标与 baseline，超过阈值即失败；只拦明显退化，不追小数点。
_Avoid_: 单测、告警

**内部知识库主链路（Main Path）**:
上传 → 发布 → 检索 → 问答 → 引用 → 反馈 → 评测 → trace；所有设计围绕这条线。
_Avoid_: 作品集主线、全功能、平台化
