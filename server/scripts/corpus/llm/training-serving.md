---
title: 推理部署：vLLM、连续批处理与量化
category: llm
tags: vLLM,PagedAttention,连续批处理,量化
summary: 从 KV Cache 分页到量化的吞吐优化
---

# 推理部署：vLLM、连续批处理与量化

## 一、它解决什么问题

自回归推理有两个阶段：prefill（处理整段输入，计算密集）和 decode（逐 token 生成，访存密集）。传统推理框架为每个请求预分配最大长度的 KV Cache，导致大量显存浪费；静态 batch 又要求同批请求同步结束，短请求被长请求拖住，GPU 利用率常在 20% 以下。

vLLM 的两个核心贡献正是针对这两点：PagedAttention 把 KV Cache 切成固定大小的 block（默认 16 个 token 一块），按需分配、用页表映射，显存碎片从 60%+ 降到 4% 以下；连续批处理（continuous batching）在每个 decode step 重新组批，完成的请求立即退出、新请求立即插入。

## 二、机制拆解

PagedAttention 的 block 是逻辑块到物理块的映射，类似操作系统的虚拟内存。一个请求的 KV 被拆成多个 block，物理上不必连续，因此可以复用已释放的 block，也支持前缀共享：相同 system prompt 的多个请求可指向同一批物理 block，配合 copy-on-write，前缀缓存命中时 prefill 成本大幅下降。

连续批处理的调度器每步维护 running、waiting、swapped 三个队列。当显存不足时把部分请求的 KV 换出到 CPU（swap），或有新请求时抢占最短剩余长度的请求。吞吐的关键参数是 `max_num_seqs`（并发序列数）和 `gpu_memory_utilization`（默认 0.9，即预扣 90% 显存给 KV Cache）。

量化方面，FP16 是基线；INT8 用 SmoothQuant 类方法处理激活离群值，精度损失约 1%；INT4 的 AWQ、GPTQ 在 7B 以上模型上损失约 1~3 分，但在小模型或数学任务上退化明显。权重量化省显存与带宽，激活量化才省算力，二者收益不同，不能混为一谈。

## 三、工程取舍

```python
from vllm import LLM, SamplingParams

llm = LLM(
    model="meta-llama/Llama-3-8B-Instruct",
    dtype="float16",
    max_model_len=8192,
    max_num_seqs=256,              # 并发序列上限
    gpu_memory_utilization=0.90,   # KV Cache 可用比例
    enable_prefix_caching=True,    # 前缀复用
    quantization=None,             # "awq" / "gptq" 可选
)
params = SamplingParams(temperature=0.7, top_p=0.9, max_tokens=512)
outs = llm.generate(prompts, params)   # 内部自动连续批处理
```

| 优化           | 吞吐提升 | 延迟影响  | 代价       |
| -------------- | -------- | --------- | ---------- |
| PagedAttention | 2~4x     | 略降      | 实现复杂   |
| 连续批处理     | 2~3x     | TTFT 略升 | 调度开销   |
| 前缀缓存       | 1.5~3x   | TTFT 降   | 命中才生效 |
| INT8 权重      | 1.3~1.8x | 基本不变  | 精度 -1%   |
| INT4 AWQ       | 1.8~2.5x | 基本不变  | 精度 -1~3% |
| 张量并行 TP=2  | 1.6~1.9x | 通信开销  | 需 NVLink  |

## 四、失败信号与验证

- 显存 OOM：`gpu_memory_utilization` 设到 0.95 且 `max_model_len` 过大，长请求进来即爆，应按 P99 长度而非最大值预估。
- 吞吐不升反降：`max_num_seqs` 远超显存承载力时调度器频繁 swap，表现为 GPU 空转、CPU 占用高。
- 前缀缓存无效：请求里混入时间戳导致前缀不一致，命中率接近 0，需把变量后置。
- 量化退化：INT4 后在数学与代码任务上掉分超过 5 个点，应回退到 INT8 或只量化权重不量化激活。
- 验证方式：压测时同时记录 TTFT（首 token 延迟）、TPOT（每 token 延迟）、吞吐（tokens/s）与 GPU 利用率，只看吞吐会掩盖尾延迟恶化。
