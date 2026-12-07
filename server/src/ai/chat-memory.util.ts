import {
  AIMessage,
  HumanMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import type { AiMessageEntity } from './entities/ai-message.entity';

export function messageText(message: BaseMessage): string {
  const content = message.content;
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return String(content ?? '').trim();
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && 'text' in part) {
        return String((part as { text?: string }).text ?? '');
      }
      return '';
    })
    .join('')
    .trim();
}

/** 粗略 token 估算：中文 1 字≈1 token，其他字符 4 字符≈1 token；够预算裁剪用。 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let tokens = 0;
  for (const char of text) {
    tokens += /[一-鿿]/.test(char) ? 1 : 0.25;
  }
  return Math.ceil(tokens);
}

/** 从最近往前保留消息，直到预算用完；返回保持原顺序。 */
export function trimHistoryByBudget(
  messages: BaseMessage[],
  budget: number,
): BaseMessage[] {
  if (budget <= 0) return [];
  const kept: BaseMessage[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const cost = estimateTokens(messageText(messages[i]));
    // 至少保留最近一条，避免预算过小导致完全无历史
    if (kept.length > 0 && used + cost > budget) break;
    kept.unshift(messages[i]);
    used += cost;
  }
  return kept;
}

export function isWorkingMessage(message: BaseMessage): boolean {
  return HumanMessage.isInstance(message) || AIMessage.isInstance(message);
}

export function dbRowsToMessages(rows: AiMessageEntity[]): BaseMessage[] {
  const out: BaseMessage[] = [];
  for (const row of rows) {
    const text = row.content?.trim();
    if (!text) continue;
    if (row.role === 'user') out.push(new HumanMessage(text));
    if (row.role === 'assistant') out.push(new AIMessage(text));
  }
  return out;
}

/** 给检索改写器用：最近几轮，助手只留短摘要，避免制度原文污染 query */
export function compactRewriteContext(history: BaseMessage[]): string {
  if (!history.length) return '';
  const lines: string[] = [];
  for (const message of history.slice(-4)) {
    const text = messageText(message);
    if (!text) continue;
    if (HumanMessage.isInstance(message)) {
      lines.push(`用户：${text.slice(0, 200)}`);
    } else if (AIMessage.isInstance(message)) {
      lines.push(`助手：${text.slice(0, 120)}`);
    }
  }
  return lines.join('\n');
}
