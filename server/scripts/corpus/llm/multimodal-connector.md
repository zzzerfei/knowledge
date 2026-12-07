---
title: 模态连接器：投影层与 Q-Former
category: llm
tags: 连接器,Q-Former,投影层,模态对齐
summary: 对比 MLP 投影与 Q-Former 的压缩代价
---

# 模态连接器：投影层与 Q-Former

## 一、它解决什么问题

视觉编码器输出的是 576 到数千个 patch 向量，维度可能是 1024；语言模型的隐藏维度可能是 4096。连接器要解决两个不匹配：语义空间不匹配（视觉特征不在语言分布里）和序列长度不匹配（patch 太多，吃光上下文）。

两条主流路线代表两种哲学。投影层（projector）只做维度映射，保留全部 patch，信息无损但 token 多。Q-Former 用固定数量的可学习 query 从视觉特征里"抽取"信息，token 少但会丢细节。选哪条，取决于任务是"描述整张图"还是"读清图里的字"。

## 二、机制拆解

投影层的典型实现是两层 MLP 加 GELU：`Linear(d_v, d_l) → GELU → Linear(d_l, d_l)`。它不改变 token 数量，只把每个 patch 从视觉维度映射到语言维度。训练时通常先只训 projector（冻结两端）做对齐，再联合微调。优点是简单、可逆、细节全保留；缺点是 576 个 token 在小上下文模型上开销大。

Q-Former 是 BLIP-2 的核心：32 个可学习 query 通过交叉注意力从视觉特征中聚合信息，输出固定 32 个 token。它同时用三个目标训练——图文对比（ITC）、图文匹配（ITM）、图像引导文本生成（ITG），因此能学到"哪些视觉信息与文本相关"。压缩比高达 18:1，但 query 数量固定意味着分辨率越高损失越大。

折中方案是池化/resampler：Qwen-VL 用 2×2 平均池化，Perceiver Resampler 用可学习 latent 做注意力池化。它们比 Q-Former 轻，比纯 MLP 省 token。实践中还有一种"分层输出"：浅层 patch 给细节、深层 query 给语义，两路拼接。

选型还要看 LLM 的上下文预算：32K 窗口下 576 个视觉 token 只占约 1.8%，压缩收益有限；而 4K 窗口下同样数量占到 14%，压缩就从"优化项"变成"必选项"。这也解释了为什么端侧小模型几乎都配重压缩连接器。

## 三、工程取舍

| 连接器              | 输出 token | 压缩比 | 细节保留 | 训练复杂度 |
| ------------------- | ---------- | ------ | -------- | ---------- |
| 2 层 MLP            | 576        | 1:1    | 最高     | 低         |
| 2×2 池化            | 144        | 4:1    | 高       | 低         |
| Perceiver Resampler | 64         | 9:1    | 中       | 中         |
| Q-Former            | 32         | 18:1   | 低       | 高         |

```python
class QFormerConnector(nn.Module):
    def __init__(self, d_vis=1024, d_llm=4096, n_query=32):
        super().__init__()
        self.query = nn.Parameter(torch.randn(n_query, d_llm) * 0.02)
        self.cross = nn.MultiheadAttention(d_llm, num_heads=8, batch_first=True)
        self.proj = nn.Linear(d_vis, d_llm)

    def forward(self, patches):                 # [B, N, d_vis]
        q = self.query.expand(patches.size(0), -1, -1)
        out, _ = self.cross(q, self.proj(patches), self.proj(patches))
        return out                              # [B, 32, d_llm]
```

## 四、失败信号与验证

- 细节丢失：图像描述准确但 OCR 全错，说明压缩过度，应换池化或降低压缩比。
- 对齐失败：连接器训练 loss 正常但下游任务不涨，检查是否在冻结 LLM 时把 projector 的学习率设得过低（建议 1e-3 量级）。
- token 溢出：多图输入时 576×4 超过上下文预算，需在连接器层做自适应池化。
- query 坍缩：Q-Former 的 32 个 query 输出高度相似，说明交叉注意力退化，需检查初始化方差与 ITC 损失权重。
- 验证方式：固定编码器与 LLM，只替换连接器做消融，分别测描述、OCR、计数三类任务，能直接看出压缩的代价落在哪类能力上。
