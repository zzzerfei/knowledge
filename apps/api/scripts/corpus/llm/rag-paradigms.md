---
title: RAG 范式：从 Naive RAG 到 Agentic RAG
category: llm
tags: RAG,检索增强,Agentic RAG,查询改写
summary: 三代 RAG 的能力边界、关键组件与成本结构对比。
---

# RAG 范式：从 Naive RAG 到 Agentic RAG

## 一、它解决什么问题

大模型的知识被冻结在训练截止日期，参数里也留不住企业内部的制度、工单和代码。RAG（Retrieval-Augmented Generation）把"记忆"从参数搬到外部索引：先检索、再拼接上下文、最后生成，让答案可以溯源到具体文档。它同时缓解三个痛点——知识过期、幻觉、无法给出出处。

但"检索一次就生成"的 Naive RAG 只在问题单跳、语料干净时成立。用户真实提问往往含糊、跨文档、需要比较；这时单轮 top-k 召回会漏掉关键证据，模型只能拿半截材料硬编。于是出现了 Advanced RAG 和 Agentic RAG 两条演进路线。

## 二、机制拆解

Naive RAG 的流程是 Index → Retrieve → Generate 三步：文档切块（常见 256–512 token，重叠 10%–20%）→ 向量化写入 HNSW 索引 → 用问题向量取 top-k（通常 k=4~8）→ 拼进 prompt 生成。它的全部优化空间集中在切块与 embedding 上。

Advanced RAG 在三段各加组件：pre-retrieval 做查询改写、HyDE、多查询扩展（Multi-Query，一般扩 3 条）；retrieval 阶段用 BM25 与稠密向量的混合召回，以 RRF（k=60）融合；post-retrieval 用 cross-encoder rerank 把 50 条候选压到 5 条，再做上下文压缩。核心是把"召回率"与"精度"拆开优化，而不是让一个 top-k 同时兼顾。

Agentic RAG 把检索降级为工具：模型自己决定是否检索、检索哪个库、要不要多跳。典型实现是 ReAct 循环 Thought → Action(search) → Observation；配合 Self-RAG 的反思判断"证据是否充分"，或 CRAG 在召回质量低时触发网络搜索兜底。代价是延迟从 1 次模型调用涨到 3–8 次。

## 三、工程取舍

| 范式 | 典型延迟 | 单次成本 | 适用问题 | 主要风险 |
|---|---|---|---|---|
| Naive RAG | 0.8–1.5s | 1x | 单跳事实问答 | 多跳必漏 |
| Advanced RAG | 1.5–3s | 1.6x | 企业知识库主场景 | 组件多、调参重 |
| Agentic RAG | 4–15s | 3–8x | 分析、对比、跨库 | 循环不收敛 |

比较务实的做法是分层：默认走 Advanced RAG，只有路由器判定问题含"对比、为什么、汇总"等意图时才升级到 Agentic，避免让全部请求为少数复杂问题付钱。

## 四、失败信号与验证

- 引用覆盖率低于 70%：答案中大量句子找不到对应 chunk，说明召回不足或模型在编。
- 多跳问题命中率骤降：构造需要两份文档交叉的问题集，对比单轮与 Agent 模式的差距。
- 检索为空仍强行作答：应有明确的"无依据"兜底话术，并统计触发比例。
- 延迟 P95 超阈值：Agent 模式的循环次数必须设上限，例如 max_steps=6。
- 增量语料上线后答案变差：用固定 100 条黄金问答回归，观察 Recall@5 的漂移。
