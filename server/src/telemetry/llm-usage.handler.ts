import { BaseCallbackHandler } from "@langchain/core/callbacks/base";

type LlmUsage = {
  promptTokens?: number;
  completionTokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  totalTokens?: number;
};

/**
 * 从模型回调里累计 token 用量。
 *
 * <p>LangChain 的 withStructuredOutput 只返回解析结果，拿不到 usage；
 * 通过挂在 callbacks 上的 handler 读 `llmOutput.tokenUsage` / `usage_metadata`。</p>
 */
export class LlmUsageHandler extends BaseCallbackHandler {
  name = "LlmUsageHandler";

  /** 本轮所有模型调用的 prompt 之和，用于成本统计 */
  promptTokens = 0;
  completionTokens = 0;
  /**
   * 单次调用的最大 prompt。
   * Agent 一轮会多次调用模型，累加值不等于任何一次的真实上下文；
   * 判断「上下文是否偏大」必须看峰值。
   */
  maxPromptTokens = 0;
  model = "";
  calls = 0;

  override handleChatModelStart(
    llm: unknown,
    _messages: unknown,
    _runId: string,
    _parentRunId?: string,
    _extraParams?: unknown,
    _tags?: string[],
    _metadata?: Record<string, unknown>,
    _runName?: string,
    _childRunId?: string,
    invocationParams?: { model?: unknown },
  ): void {
    const model = invocationParams?.model;
    if (!this.model && model) this.model = String(model);
    void llm;
  }

  override handleLLMEnd(output: unknown): void {
    const typed = output as {
      llmOutput?: { tokenUsage?: LlmUsage; usage?: LlmUsage };
      generations?: Array<Array<{ message?: { usage_metadata?: LlmUsage } }>>;
    };
    const usage =
      typed?.llmOutput?.tokenUsage ??
      typed?.llmOutput?.usage ??
      typed?.generations?.[0]?.[0]?.message?.usage_metadata;
    if (!usage) return;

    const promptTokens = Number(usage.promptTokens ?? usage.input_tokens ?? 0);
    this.promptTokens += promptTokens;
    this.maxPromptTokens = Math.max(this.maxPromptTokens, promptTokens);
    this.completionTokens += Number(
      usage.completionTokens ?? usage.output_tokens ?? 0,
    );
    this.calls += 1;
  }
}
