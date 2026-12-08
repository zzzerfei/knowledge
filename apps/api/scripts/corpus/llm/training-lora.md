---
title: LoRA 与参数高效微调
category: llm
tags: LoRA,PEFT,rank,QLoRA
summary: 冻住主干只训低秩矩阵，讲 rank 与 alpha
---

# LoRA 与参数高效微调

## 一、它解决什么问题

全参微调一个 7B 模型，Adam 优化器状态下需要约 84GB 显存（权重 14GB fp16 + 梯度 14GB + 优化器状态 56GB），单卡放不下，多卡成本高。更麻烦的是每个业务方都要存一份完整权重，几十个租户就是几百 GB。

LoRA（Low-Rank Adaptation）的假设是：微调带来的权重变化 ΔW 是低秩的。既然原本是 d×k 的大矩阵，可以用 d×r 和 r×k 两个小矩阵相乘近似，只训练这两个小矩阵。这样可训练参数降到原来的 0.1%~1%，且推理时可以合并回原权重，不增加延迟。

## 二、机制拆解

前向计算是 `h = Wx + (α/r)·BAx`，其中 A 是 r×k 的高斯初始化、B 是 d×r 的零初始化，保证训练开始时 ΔW=0，不破坏原模型。r 是秩，常见取值 8、16、32、64；alpha 是缩放系数，有效学习率与 α/r 相关，实践里常设 α = 2r（如 r=16、α=32）。

目标模块的选择比 rank 更影响效果。经验规律：只加在 attention 的 q、v 上能省参数但效果一般；加到 q、k、v、o 四个投影效果更好；进一步加到 MLP 的 gate、up、down 三个矩阵时，7B 模型的 LoRA 参数量约为全参的 2%~4%，效果最接近全参微调。

QLoRA 在此之上把主权重用 4-bit NormalFloat（NF4）量化，并用 double quantization 压缩量化常数，再用 paged optimizer 处理显存峰值。7B 模型可在单张 24GB 显卡上微调，代价是训练速度下降约 30%~40%，且量化误差会在极端任务上体现。

还有一个常被忽略的耦合关系：rank 与学习率并不独立。r 增大时等效更新幅度随之变大，若不同步下调 lr 或 alpha，小数据上几百步就会过拟合。多任务场景可以用 DoRA 或 MoRA 提升低秩表达力，但代价是显存与实现复杂度上升，收益要到 r≥64 时才明显。

## 三、工程取舍

```python
from peft import LoraConfig, get_peft_model

cfg = LoraConfig(
    r=16, lora_alpha=32, lora_dropout=0.05,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                    "gate_proj", "up_proj", "down_proj"],
    bias="none", task_type="CAUSAL_LM",
)
model = get_peft_model(base_model, cfg)
model.print_trainable_parameters()   # 约 1%~4%
```

| 方案               | 可训练参数 | 7B 显存 | 效果     | 场景       |
| ------------------ | ---------- | ------- | -------- | ---------- |
| 全参               | 100%       | 80GB+   | 最好     | 有卡有数据 |
| LoRA r=8 (q,v)     | 0.1%       | 20GB    | 中       | 快速验证   |
| LoRA r=32 (全投影) | 2%~4%      | 24GB    | 接近全参 | 生产常用   |
| QLoRA r=64         | 3%~5%      | 10~16GB | 略低     | 单卡微调   |

| 参数    | 建议      | 说明             |
| ------- | --------- | ---------------- |
| r       | 16~64     | 任务越复杂取越大 |
| alpha   | 2r        | 缩放与 r 联动    |
| lr      | 1e-4~2e-4 | 比全参高一个量级 |
| dropout | 0.05      | 小数据防过拟合   |

## 四、失败信号与验证

- 效果不如预期：先检查 target_modules 是否漏了 MLP 层，再考虑加 rank，顺序不要反。
- 训练不收敛：B 全零初始化下若 lr 过小（<1e-5），前几百步几乎无更新，表现为 loss 平台期。
- 合并后精度下降：合并时用 fp32 计算 `W + (α/r)BA` 再转回 fp16，直接在 fp16 下相加会累积误差。
- 多租户串味：多个 LoRA 适配器热切换时未隔离缓存，导致 A 租户的适配器作用到 B 的请求，需按 adapter 名做会话绑定。
- 验证方式：对比 LoRA 与全参在目标任务上的通过率差距，若超过 3 个点且数据量充足，说明 rank 或模块覆盖不足。
