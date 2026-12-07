---
title: 多模态 RAG 与 Agent
category: llm
tags: 多模态RAG,向量检索,Agent,工具编排
summary: 图文混合文档的切块、检索与工具编排
---

# 多模态 RAG 与 Agent

## 一、它解决什么问题

企业文档大多不是纯文本：产品手册里有结构图、财务报表是扫描件、维修记录带现场照片。纯文本 RAG 遇到这些内容只能读到 OCR 后的残缺文字，丢失版式与图像语义。多模态 RAG 要让检索与生成都能处理图、文、表混排的页面。

Agent 则解决另一类问题：有些信息不在索引里，需要实时查询或调用工具——比如"把这张图里的表格转成 CSV"或"对比这两版电路图"。这要求模型能自主决定"看图"还是"查库"还是"调函数"。

## 二、机制拆解

多模态 RAG 的第一步是切块策略。按页切块最常用，但一页可能有多个图表，需再做"图块 + 图注 + 上下文段落"的三元组绑定。第二步是嵌入：文本用文本嵌入模型，图像用 CLIP/SigLIP 或专用的文档图像嵌入模型（如 ColPali，直接对页面图像做多向量表示，跳过 OCR）。

检索阶段做混合召回：文本向量 + 图像向量 + BM25 关键词，用 RRF（reciprocal rank fusion）融合，再交给重排模型。重排可用跨模态模型给"问题—页面图像"打分，这一步对多模态尤其重要，因为视觉相似不等于语义相关。

生成阶段把召回内容组装成多模态提示：图像以 base64 或 URL 传入，附上图注与来源页码。Agent 层用工具调用来扩展能力，工具包括 `ocr_extract`、`chart_to_table`、`compare_images`、`search_docs`，每个工具有明确的输入 schema 与超时，并用最大步数（如 8 步）防止无限循环。

## 三、工程取舍

```python
TOOLS = [
    {"name": "search_docs", "description": "按问题检索文档页",
     "input_schema": {"type": "object", "properties": {"q": {"type": "string"}},
                      "required": ["q"]}},
    {"name": "chart_to_table", "description": "把图表转为结构化表格",
     "input_schema": {"type": "object", "properties": {"image_id": {"type": "string"}},
                      "required": ["image_id"]}},
]

def run(question, max_steps=8):
    ctx = []
    for _ in range(max_steps):
        action = llm_decide(question, ctx, TOOLS)
        if action["type"] == "final":
            return action["answer"]
        obs = call_tool(action["name"], action["args"])
        ctx.append({"tool": action["name"], "obs": obs})
    return "达到最大步数，请缩小问题范围"
```

| 检索方式               | 召回质量 | 成本 | 适用     |
| ---------------------- | -------- | ---- | -------- |
| OCR + 文本向量         | 中       | 低   | 纯文字页 |
| 页面图像向量 (ColPali) | 高       | 中高 | 版式复杂 |
| 混合 + RRF             | 最高     | 高   | 生产推荐 |
| 图注文本向量           | 低       | 最低 | 快速验证 |

| 环节  | 关键指标   | 目标   |
| ----- | ---------- | ------ |
| 召回  | Recall@10  | > 0.85 |
| 重排  | nDCG@5     | > 0.7  |
| 生成  | 引用准确率 | > 0.9  |
| Agent | 任务完成率 | 按场景 |

## 四、失败信号与验证

- 图文脱节：召回了页面图像但没带图注，模型凭想象描述，需强制三元组绑定。
- 引用错页：答案正确但页码错误，说明重排与生成使用了不同来源，需在提示中显式标注 chunk_id。
- Agent 打转：反复调用 `search_docs` 且 query 不变，需加步数上限与"相同工具连续调用检测"。
- 工具超时：`chart_to_table` 超过 30 秒未返回，整条链路被拖死，需独立超时与降级返回原文。
- 验证方式：构建含"纯文本页、图表页、扫描件"三类问题的评测集，分别测召回与最终答案准确率，能定位问题出在检索还是生成。
