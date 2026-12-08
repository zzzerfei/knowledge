/**
 * 提示词资产的最小结构。
 *
 * static 是每次调用都完全一致的前缀（system message），dynamic 是本轮才会变的片段，
 * 统一拼到用户消息尾部：既保住前缀缓存命中率，也让静态文案可以独立评审与版本化。
 */
export type PromptDefinition<TArgs = void> = {
  /** 稳定标识，改文案不改 id */
  id: string;
  /** 文案版本，语义变化时递增 */
  version: number;
  /** 固定 system 前缀 */
  static: string;
  /** 本轮动态片段；返回空字符串表示没有 */
  dynamic?: (args: TArgs) => string;
  /** 完整 system；无法把动态片段拆到用户消息时使用 */
  build: (args: TArgs) => string;
};

export function definePrompt<TArgs = void>(
  def: Omit<PromptDefinition<TArgs>, "build">,
): PromptDefinition<TArgs> {
  return {
    ...def,
    build: (args) => {
      const fragment = def.dynamic?.(args);
      return fragment ? `${def.static}\n\n${fragment}` : def.static;
    },
  };
}

/** 形如 kb_answer_agent@1，写入每轮 meta，便于按版本对比质量 */
export function promptRef(prompt: { id: string; version: number }): string {
  return `${prompt.id}@${prompt.version}`;
}

/** 动态片段追加到用户消息尾部，保持 system 前缀稳定 */
export function appendDynamic(question: string, fragment?: string): string {
  return fragment ? `${question}\n\n${fragment}` : question;
}
