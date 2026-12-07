import type { ChatIntent } from "../chat-query-rewrite.service";
import { definePrompt } from "./types";

type ChatAnswerArgs = {
  intent: ChatIntent;
  hasKb: boolean;
  hasWeb: boolean;
};

/** 非流式问答的 system 前缀；本轮是否命中资料/联网只影响 dynamic 片段 */
export const KB_ANSWER_JSON_PROMPT = definePrompt<ChatAnswerArgs>({
  id: "kb_answer_json",
  version: 1,
  static:
    "你是企业知识库助手。结合对话历史和记忆里的用户背景回答。" +
    "制度/流程以本轮知识库资料为准，不要用记忆替代文档。" +
    "若资料不足以回答，明确说不知道。回答简洁，必要时列出条目。",
  dynamic: ({ intent, hasKb, hasWeb }) => {
    let prompt = "";
    if (hasKb) {
      prompt +=
        "凡是依据某条资料作出的陈述，必须在句末标注对应编号，如 [1]、[2]。" +
        "编号必须与资料列表一致，不要标注未使用的编号，不要编造文档标题或链接。";
    } else if (intent === "kb" || intent === "kb_then_web") {
      prompt += "知识库没有切题资料，不要编造内部制度。";
    }
    if (hasWeb) {
      prompt +=
        "联网结果只作公开信息补充，用标题+链接说明，不要写成公司内部规定。";
    }
    if (intent === "chitchat" || intent === "profile") {
      prompt += "可回应寒暄或个人偏好，不要编造制度。";
    }
    return prompt;
  },
});
