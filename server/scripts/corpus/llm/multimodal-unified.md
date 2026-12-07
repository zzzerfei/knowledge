---
title: 统一多模态模型
category: llm
tags: 统一模型,离散token,任意模态,自回归
summary: 用离散 token 把图文放进同一序列
---

# 统一多模态模型

## 一、它解决什么问题

三段式架构只能"理解"图像，不能"生成"图像。要做图文双向（看图说话、说话画图），要么外挂扩散模型做两段式流水线，要么把图像也变成 token，让同一个自回归 Transformer 同时处理输入与输出。后者就是统一多模态模型。

统一的价值在于共享参数与共享上下文：模型可以在同一个序列里读图、写文、再生成图，中间的推理过程不需要跨模型传递。代价是离散化带来的信息损失，以及图像 token 生成速度远慢于文本。

## 二、机制拆解

关键是图像 tokenizer。VQ-VAE 用码本把图像量化成离散 token：把 256×256 图像压到 16×16 的 latent，每个位置从 8192 大小的码本里选一个索引，于是得到 256 个 token。VQGAN 在其上加对抗损失与感知损失提升重建质量。较新的 FSQ（有限标量量化）和连续 VAE + 扩散头则试图绕开码本坍缩问题。

序列组织方式有两种：交错式（文本与图像 token 按自然顺序排列，如 Chameleon）和前缀式（图像 token 全部放在文本前，如 Emu）。交错式更通用，但需要处理不同模态的 tokenizer 边界；前缀式实现简单，但生成时无法边写边画。

训练上要解决模态不平衡：文本 token 的信息密度远高于图像 token，若按 token 平均算 loss，图像会主导梯度。常用做法是按模态加权，或对图像 token 使用不同的学习率。生成图像时还要处理"token 到像素"的解码，通常接一个扩散解码器提升保真度。

## 三、工程取舍

```python
# 统一序列示意
# [BOS] 文本 token ... [IMG] v1 v2 ... v256 [/IMG] 文本 token ... [EOS]
def build_sequence(text_ids, image_codes, img_begin, img_end):
    return text_ids[:1] + image_codes + [img_end] + text_ids[1:]

# 模态加权 loss：图像 token 权重低于文本
def weighted_ce(logits, labels, modality_mask, w_text=1.0, w_img=0.3):
    loss = F.cross_entropy(logits, labels, reduction="none")
    w = torch.where(modality_mask, w_img, w_text)
    return (loss * w).mean()
```

| 方案               | 图像表示    | 生成质量 | 训练难度 |
| ------------------ | ----------- | -------- | -------- |
| VQ-VAE             | 离散码本    | 中       | 中       |
| VQGAN              | 离散 + 对抗 | 较高     | 高       |
| FSQ                | 无码本离散  | 中高     | 低       |
| 连续 VAE + 扩散头  | 连续        | 最高     | 高       |
| 外挂扩散（两段式） | 不统一      | 最高     | 低       |

## 四、失败信号与验证

- 重建失真：图像 token 解码后文字模糊，说明码本太小或下采样过度，需提升码本或分辨率。
- 模态失衡：训练后文本能力下降明显，检查是否未做模态加权，图像 loss 占比过高。
- 生成缓慢：一张 256 token 的图在自回归下需要 256 步解码，端到端延迟是文本的数十倍，需并行解码或蒸馏。
- 语义断裂：模型能生成图但不符合前文描述，说明跨模态注意力未充分训练，需增加交错数据。
- 验证方式：分别测理解（VQA）、生成（FID/CLIP score）、以及交错任务（看图续写再配图），三者分开评估，避免用单一指标掩盖某一模态退化。
