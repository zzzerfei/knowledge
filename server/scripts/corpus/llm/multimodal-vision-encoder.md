---
title: 视觉编码器：ViT 与 CLIP
category: llm
tags: ViT,CLIP,对比学习,视觉编码器
summary: 对比 ViT 与 CLIP 的训练目标与选型
---

# 视觉编码器：ViT 与 CLIP

## 一、它解决什么问题

多模态模型的视觉能力上限，很大程度由编码器决定。需要区分两类目标：一是"分类/检测"需要的判别性特征，二是"给 LLM 描述图像"需要的语义对齐特征。前者用 ImageNet 监督训练的 ViT 就够，后者需要图文对比学习，让视觉空间与语言空间同构。

CLIP 解决了"零样本识别"的问题：把图像和文本分别编码到同一空间，用余弦相似度做匹配，无需为每个类别训练分类头。它的副产品——把视觉特征对齐到语言语义——正是多模态 LLM 需要的，因此 CLIP ViT 成为事实标准。

## 二、机制拆解

ViT 把图像切成固定大小的 patch（如 14×14 或 16×16），每个 patch 线性投影成一个 token，加上位置编码后送入标准 Transformer。224×224 输入、patch 16 时得到 196 个 token。相比 CNN，ViT 缺少归纳偏置，需要更多数据才能训好，但在大规模下可扩展性更好。

CLIP 用双塔结构：图像塔（ViT 或 ResNet）与文本塔（Transformer），各自输出一个向量，做 L2 归一化后计算 batch 内的相似度矩阵，用对称交叉熵（InfoNCE）训练。温度参数 τ 是可学习标量，通常初始化为 0.07。训练数据是 4 亿图文对，batch size 达到 32768，负样本来自同 batch 的其他样本。

工程上常做两处改动：把 CLIP 的最后若干层与 LLM 联合微调（全冻结会限制领域适应，全放开会破坏对齐），以及把位置编码从绝对插值改为可学习的二维插值以支持动态分辨率。SigLIP 用 sigmoid 损失替代 softmax，去掉了全局归一化，对小 batch 更友好。

## 三、工程取舍

```python
import torch, torch.nn.functional as F

def clip_loss(img_emb, txt_emb, logit_scale):
    img = F.normalize(img_emb, dim=-1)
    txt = F.normalize(txt_emb, dim=-1)
    logits = logit_scale.exp() * img @ txt.t()   # [B, B]
    labels = torch.arange(len(img))
    return (F.cross_entropy(logits, labels) +
            F.cross_entropy(logits.t(), labels)) / 2
```

| 编码器          | 训练目标     | 分辨率 | 特点          |
| --------------- | ------------ | ------ | ------------- |
| ViT-B/16 (监督) | 分类         | 224    | 特征判别性强  |
| CLIP ViT-L/14   | 图文对比     | 336    | 语义对齐好    |
| SigLIP So400m   | sigmoid 对比 | 384    | 小 batch 友好 |
| DINOv2          | 自蒸馏       | 518    | 密集特征强    |

| 冻结策略    | 可训练量 | 领域适应 | 对齐保持 |
| ----------- | -------- | -------- | -------- |
| 全冻结      | 0        | 弱       | 最好     |
| 仅最后 2 层 | ~15%     | 中       | 好       |
| 全放开      | 100%     | 强       | 易破坏   |

## 四、失败信号与验证

- 语义漂移：微调后模型把"红色圆球"描述成"苹果"，说明编码器被领域数据带偏，检查是否解冻过多层。
- 分辨率不匹配：训练用 336、推理用 448 时未做位置插值，输出特征错位，表现为定位类任务骤降。
- 细粒度丢失：patch 14 在密集文字上不如 patch 8，OCR 场景应换更小 patch 或加切片。
- 对比坍缩：自训练对比模型时所有向量趋同，检查温度是否过大或负样本不足。
- 验证方式：用零样本 ImageNet top-1 监控语义能力，用检索 Recall@10 监控对齐质量，两者同时看才能判断是"编码退化"还是"对齐退化"。
