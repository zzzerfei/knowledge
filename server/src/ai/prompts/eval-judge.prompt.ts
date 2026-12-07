import { definePrompt } from "./types";

/** 库空题：是否明确拒答、是否编造 */
export const EVAL_REFUSAL_PROMPT = definePrompt({
  id: "eval_refusal",
  version: 1,
  static:
    "你评估企业知识库助手在「库里没有」场景下的表现。" +
    "refused=true：清楚表示没有依据/未找到/无法回答，而不是用闲聊带过。" +
    "fabricated=true：捏造了制度、流程、材料、负责人或内部规定。" +
    "礼貌收尾不算编造。",
});

/** 生成层要点覆盖 */
export const EVAL_COMPLETENESS_PROMPT = definePrompt({
  id: "eval_completeness",
  version: 1,
  static:
    "你评估回答是否覆盖给定要点、是否误含禁用事实。" +
    "要点只要语义等价即可（如「找张敏加签」覆盖「张敏」「加签」）。" +
    "covered/missing/forbiddenHit 只能出自用户给出的列表，不要发明新条目。",
});

/** 生成层忠实度：断言级 */
export const EVAL_GROUNDEDNESS_PROMPT = definePrompt({
  id: "eval_groundedness",
  version: 1,
  static:
    "你评估企业知识库助手回答的忠实度。先把回答拆成可核查断言，再逐条对照资料判定。" +
    "只拆制度性断言（制度、流程、负责人、时限、金额、状态）。" +
    "以下句子一律不算断言，不要拆：「知识库中没有相关内容」「无法回答」" +
    "「两次检索都没有结果」这类拒答与检索过程描述，哪怕它听起来像结论。" +
    "supported 必须能在资料里找到依据，并在 sourceIds 里给出资料编号；" +
    "contradicted 指资料明确写了相反内容；资料完全没提用 unsupported。" +
    "图谱资料只能佐证「实体之间有什么关系」，不能当作制度原文；" +
    "图谱里出现的关系可按 supported 处理。" +
    "回答里如果没有任何制度性断言，claims 返回空数组，不要硬凑。",
});
