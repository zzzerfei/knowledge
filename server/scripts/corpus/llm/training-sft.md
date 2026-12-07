---
title: SFT 数据构造与训练
category: llm
tags: SFT,指令微调,数据构造,Loss掩码
summary: 讲清配比、loss mask 与超参的实操细节
---

# SFT 数据构造与训练

## 一、它解决什么问题

预训练模型会续写，但不会听指令。SFT（Supervised Fine-Tuning）用"指令—回答"对把续写能力对齐到对话格式，是后训练流程里最直接影响体感的一步。很多团队把 SFT 当成"喂数据就行"，结果模型在基准上提升有限，却出现了格式僵硬、拒答过度、以及通用能力退化。

根因往往不在数据量，而在数据构造的三个隐性问题：任务配比失衡（单一任务占 80%）、回答风格不一致（同一问题有的简洁有的冗长）、以及 loss 计算把 prompt 部分也算进去，导致模型学会"复述问题"而不是"回答问题"。

## 二、机制拆解

数据形态有三种：单轮指令对、多轮对话、以及带工具调用的轨迹。多轮数据要保证 role 交替正确，system 只在开头出现一次。质量维度包括：指令是否明确、回答是否正确、是否存在幻觉引用、以及格式是否统一。

训练时最关键的是 loss mask：只在 assistant 回复的 token 上计算交叉熵，prompt 部分 label 置为 -100。这样模型学的是"给定上下文生成回答"，而不是"续写整段对话"。多轮场景下，每个 assistant 轮次都要算 loss，user 轮次不算。

超参经验值：学习率 1e-5 ~ 2e-5（全参）或 1e-4 ~ 2e-4（LoRA），epoch 2~~3，warmup 3%~~5%，batch size 用梯度累积凑到 64~~128 条序列。数据量在 1 万~~10 万条高质量样本时收益最明显，超过后需要靠配比和质量提升而非堆量。配比上，通用对话、领域任务、拒答与安全样本大致 5:3:2，具体随业务调整。

训练后要做能力回归：既看目标任务通过率，也看通用基准（如 MMLU）是否掉点，掉超过 2 个点通常意味着配比过窄或学习率过高。

## 三、工程取舍

```python
# 只对 assistant 段计算 loss
def build_labels(input_ids, tokenizer, messages):
    labels = [-100] * len(input_ids)
    for i, msg in enumerate(messages):
        if msg["role"] == "assistant":
            span = tokenizer(msg["content"], add_special_tokens=False)["input_ids"]
            start = find_subsequence(input_ids, span)
            labels[start:start + len(span)] = span   # 仅此处回传梯度
    return labels
```

| 决策   | 选项 A  | 选项 B       | 建议                  |
| ------ | ------- | ------------ | --------------------- |
| 数据量 | 1k 精选 | 100k 爬取    | 精选优先              |
| epoch  | 1       | 3            | 2 起步                |
| loss   | 全序列  | 仅 assistant | 仅 assistant          |
| 学习率 | 2e-5    | 2e-4         | 全参 2e-5 / LoRA 2e-4 |
| 风格   | 混合    | 统一         | 统一为主，少量多样    |

## 四、失败信号与验证

- 复述问题：模型回答开头重复用户提问，通常是 loss mask 没做或 prompt 混入 label。
- 格式僵化：所有回答都以"当然可以"开头，说明模板单一，需增加风格多样性样本。
- 通用退化：MMLU 掉 3 个点以上，检查领域数据占比是否超过 50%，适当回掺通用数据。
- 拒答过度：安全样本比例过高会让模型对正常请求也拒答，需配比校准并单独评测误拒率。
- 过拟合：训练 loss 降到 0.2 而验证集 loss 回升，应立即早停，SFT 阶段 2~3 epoch 足够。
