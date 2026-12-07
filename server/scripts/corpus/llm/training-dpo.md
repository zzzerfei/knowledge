---
title: DPO 原理与调参
category: llm
tags: DPO,偏好优化,beta,参考模型
summary: 绕开奖励模型，重点讲 beta 与数据调参
---

# DPO 原理与调参

## 一、它解决什么问题

RLHF 有效但昂贵：要单独训练奖励模型、要同时驻留四个模型、PPO 的训练稳定性依赖大量工程技巧。DPO（Direct Preference Optimization）指出，RLHF 的最优策略与奖励之间存在闭式关系，可以直接用偏好对优化策略，省掉显式 RM 和在线采样。

代价是 DPO 变成离线算法：它只能从固定的偏好数据里学，无法像 PPO 那样探索新回答。因此 DPO 的效果高度依赖偏好数据的覆盖度，数据里没有的行为它学不到，数据里有偏的行为它会被放大。

## 二、机制拆解

推导的核心是：在 KL 约束下最大化期望奖励，其最优解满足 `π*(y|x) ∝ π_ref(y|x)·exp(r(x,y)/β)`，反解得到 `r(x,y) = β·log(π*(y|x)/π_ref(y|x)) + β·log Z(x)`。把奖励替换进 Bradley-Terry 模型后，配分函数 Z(x) 在成对比较中被消掉，于是得到可直接优化的损失：

`L_DPO = -log σ( β·[log π(y_w|x)/π_ref(y_w|x) - log π(y_l|x)/π_ref(y_l|x)] )`

其中 `y_w` 是 chosen、`y_l` 是 rejected。直觉是：提高 chosen 的相对概率、压低 rejected 的相对概率，同时用 π_ref 做锚点防止偏离过远。β 就是锚定强度。

超参经验：β 取 0.1 是常用默认值，0.01~~0.05 更激进（学得快但易跑偏），0.2~~0.5 更保守（接近 SFT 行为）。学习率 5e-7 ~ 5e-6，比 SFT 低一到两个量级。训练 1~~2 epoch，偏好对 5 千~~5 万条即可见效。关键技巧是 chosen 与 rejected 共用同一个 prompt、长度相近，否则模型会学到"短的就是好的"。

数据构造上有两个易忽略点。一是 chosen 必须显著优于 rejected，若两者质量接近，margin 信号太弱，模型学不到差异；二是要保留一部分"困难对"，即优劣差异细微的样本，否则模型只学会区分明显好坏，在细粒度偏好上仍然平庸。这两点共同决定了 DPO 的上限。

## 三、工程取舍

```python
def dpo_loss(policy, ref, batch, beta=0.1):
    # 分别计算 chosen / rejected 的序列对数概率
    lp_w  = seq_logprob(policy, batch["chosen"])
    lp_l  = seq_logprob(policy, batch["rejected"])
    with torch.no_grad():
        rp_w = seq_logprob(ref, batch["chosen"])
        rp_l = seq_logprob(ref, batch["rejected"])
    margin = beta * ((lp_w - rp_w) - (lp_l - rp_l))
    loss = -F.logsigmoid(margin).mean()
    acc = (margin > 0).float().mean()      # 监控偏好准确率
    return loss, acc
```

| 参数   | 保守 | 默认 | 激进 | 症状            |
| ------ | ---- | ---- | ---- | --------------- |
| β      | 0.3  | 0.1  | 0.01 | 小 β 易跑偏     |
| lr     | 5e-7 | 1e-6 | 5e-6 | 大 lr 崩溃      |
| epoch  | 1    | 1~2  | 3    | 多 epoch 过拟合 |
| 数据量 | 5k   | 20k  | 50k+ | 少数据信号弱    |

| 对比       | RLHF(PPO) | DPO    |
| ---------- | --------- | ------ |
| 需奖励模型 | 是        | 否     |
| 在线采样   | 是        | 否     |
| 显存       | 4 模型    | 2 模型 |
| 稳定性     | 调参难    | 较稳   |

## 四、失败信号与验证

- 长度失控：chosen 平均比 rejected 长 30% 以上，模型会偏好啰嗦，需长度匹配或加长度归一化。
- 双降：chosen 与 rejected 的 logprob 同时下降，说明 β 太小或 lr 太大，模型在无差别压低概率。
- 偏好准确率饱和：训练集 acc 到 95% 但验证集停在 60%，典型过拟合，减 epoch 或加数据多样性。
- 通用能力受损：DPO 后基准掉点明显，检查 β 是否过小导致偏离参考模型太远。
- 验证方式：固定一批留出偏好对，监控 `margin` 分布与人工盲评的一致性，同时对比 SFT 基线回答长度分布。
