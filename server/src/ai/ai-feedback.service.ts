import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { nextSnowflakeId } from '../common/snowflake-id';
import { AiFeedbackEntity } from './entities/ai-feedback.entity';
import { AiMessageEntity } from './entities/ai-message.entity';
import { AiSessionEntity } from './entities/ai-session.entity';

export type FeedbackItem = {
  messageId: string;
  rating: 1 | -1;
  reason: string | null;
};

/**
 * 回答级反馈：用户给自己的回答点赞/点踩。
 *
 * <p>只允许评价自己会话里的 assistant 消息，唯一键 (message_id, user_id) 防重；
 * 重复提交视为修改，点掉同一按钮则删除。</p>
 */
@Injectable()
export class AiFeedbackService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
  ) {}

  async upsert(
    userId: string,
    messageId: string,
    rating: 1 | -1,
    reason?: string,
  ): Promise<FeedbackItem> {
    const message = await this.assertOwnAssistantMessage(userId, messageId);
    const reasonText = reason?.trim().slice(0, 200) || null;
    await this.em.query(
      `INSERT INTO kh_ai_feedback
         (id, message_id, session_id, trace_id, user_id, rating, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (message_id, user_id)
       DO UPDATE SET rating = EXCLUDED.rating,
                     reason = EXCLUDED.reason,
                     updated_at = NOW()`,
      [
        nextSnowflakeId(),
        messageId,
        message.sessionId,
        message.traceId ?? null,
        userId,
        rating,
        reasonText,
      ],
    );
    return { messageId, rating, reason: reasonText };
  }

  async remove(userId: string, messageId: string) {
    await this.assertOwnAssistantMessage(userId, messageId);
    await this.em.delete(AiFeedbackEntity, { messageId, userId });
    return { messageId, rating: null };
  }

  /** 会话内自己的评价，进入会话时回填按钮状态 */
  async listForSession(
    userId: string,
    sessionId: string,
  ): Promise<FeedbackItem[]> {
    const session = await this.em.findOne(AiSessionEntity, {
      where: { id: sessionId, userId },
    });
    if (!session) throw new NotFoundException('会话不存在');
    const rows = await this.em.find(AiFeedbackEntity, {
      where: { sessionId, userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => ({
      messageId: row.messageId,
      rating: row.rating === -1 ? -1 : 1,
      reason: row.reason ?? null,
    }));
  }

  private async assertOwnAssistantMessage(userId: string, messageId: string) {
    const message = await this.em.findOne(AiMessageEntity, {
      where: { id: messageId, role: 'assistant' },
    });
    if (!message) throw new NotFoundException('消息不存在');
    const session = await this.em.findOne(AiSessionEntity, {
      where: { id: message.sessionId, userId },
    });
    if (!session) throw new NotFoundException('消息不存在');
    return message;
  }
}
