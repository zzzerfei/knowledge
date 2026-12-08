import { Injectable, NotFoundException } from '@nestjs/common';
import {
  feedbackToEvalCase,
  maskUserLabel,
  normalizeTextList,
} from './feedback-case';
import {
  FeedbackRepository,
  type EvalCaseRow,
  type FeedbackListQuery,
  type FeedbackRow,
} from './feedback.repository';
import type {
  PromoteFeedbackDto,
  TriageFeedbackDto,
} from './dto/feedback.dto';
import type { ChatSource } from './chat.types';
import type { FeedbackStatus } from './entities/ai-feedback.entity';

export type FeedbackItem = {
  messageId: string;
  rating: 1 | -1;
  reason: string | null;
};

export type AdminFeedbackItem = {
  id: string;
  messageId: string;
  sessionId: string;
  traceId: string | null;
  rating: 1 | -1;
  reason: string | null;
  status: FeedbackStatus;
  adminNote: string | null;
  handledBy: string | null;
  handledByName: string | null;
  handledAt: Date | null;
  promotedCaseId: string | null;
  question: string | null;
  user: { username: string; realName: string };
  createdAt: Date;
  updatedAt: Date;
};

export type AdminFeedbackDetail = AdminFeedbackItem & {
  answer: string | null;
  sources: ChatSource[] | null;
};

export type EvalCaseItem = {
  id: string;
  feedbackId: string;
  messageId: string;
  question: string;
  answer: string;
  answerable: boolean;
  goldDocTitles: string[];
  keyPoints: string[];
  mustNotContain: string[];
  exportBatch: string | null;
  exportedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
};

/**
 * 回答级反馈：用户给自己的回答点赞/点踩。
 *
 * <p>员工侧只允许评价自己会话里的 assistant 消息，唯一键 (message_id, user_id) 防重；
 * 重复提交视为修改，取消是删除。管理端负责列表、处理和提升评测用例。</p>
 */
@Injectable()
export class AiFeedbackService {
  constructor(private readonly repo: FeedbackRepository) {}

  async upsert(
    userId: string,
    messageId: string,
    rating: 1 | -1,
    reason?: string,
  ): Promise<FeedbackItem> {
    const message = await this.repo.findOwnedAssistantMessage(userId, messageId);
    if (!message) throw new NotFoundException('消息不存在');
    const reasonText = reason?.trim().slice(0, 200) || null;
    await this.repo.upsertFeedback({
      userId,
      messageId,
      sessionId: message.sessionId,
      traceId: message.traceId,
      rating,
      reason: reasonText,
    });
    return { messageId, rating, reason: reasonText };
  }

  async remove(userId: string, messageId: string) {
    const message = await this.repo.findOwnedAssistantMessage(userId, messageId);
    if (!message) throw new NotFoundException('消息不存在');
    await this.repo.deleteFeedback(userId, messageId);
    return { messageId, rating: null };
  }

  /** 会话内自己的评价，进入会话时回填按钮状态 */
  async listForSession(
    userId: string,
    sessionId: string,
  ): Promise<FeedbackItem[]> {
    const session = await this.repo.findOwnedSession(userId, sessionId);
    if (!session) throw new NotFoundException('会话不存在');
    const rows = await this.repo.listSessionFeedback(userId, sessionId);
    return rows.map((row) => ({
      messageId: row.messageId,
      rating: row.rating === -1 ? -1 : 1,
      reason: row.reason ?? null,
    }));
  }

  async page(query: FeedbackListQuery) {
    const result = await this.repo.pageFeedback(query);
    return {
      ...result,
      items: result.items.map((row) => this.toAdminItem(row)),
    };
  }

  async detail(id: string): Promise<AdminFeedbackDetail> {
    const row = await this.repo.getFeedback(id);
    if (!row) throw new NotFoundException('反馈不存在');
    return this.toDetail(row);
  }

  async triage(
    id: string,
    dto: TriageFeedbackDto,
    adminUserId: string,
  ): Promise<AdminFeedbackDetail> {
    const current = await this.repo.getFeedback(id);
    if (!current) throw new NotFoundException('反馈不存在');

    const adminNote = dto.adminNote?.trim().slice(0, 500) || null;
    // 重复提交同一状态 / 备注：直接返回，不刷新处理时间
    if (current.status === dto.status && (current.adminNote ?? null) === adminNote) {
      return this.toDetail(current);
    }

    await this.repo.updateTriage({
      id,
      status: dto.status,
      adminNote,
      handledBy: adminUserId,
    });
    const updated = await this.repo.getFeedback(id);
    if (!updated) throw new NotFoundException('反馈不存在');
    return this.toDetail(updated);
  }

  async promote(
    id: string,
    dto: PromoteFeedbackDto,
    adminUserId: string,
  ): Promise<EvalCaseItem> {
    const current = await this.repo.getFeedback(id);
    if (!current) throw new NotFoundException('反馈不存在');

    if (current.promotedCaseId) {
      const existing = await this.repo.findCaseByFeedback(id);
      if (existing) return this.toCase(existing);
    }

    const expectation = {
      answerable: dto.answerable,
      goldDocTitles: normalizeTextList(dto.goldDocTitles),
      keyPoints: normalizeTextList(dto.keyPoints),
      mustNotContain: normalizeTextList(dto.mustNotContain),
    };
    // 纯映射先跑一遍，保证管理端补充的期望能生成合法评测用例
    feedbackToEvalCase({
      feedbackId: current.id,
      question: current.question ?? '',
      answer: current.answer ?? '',
      ...expectation,
    });

    const created = await this.repo.promote(id, expectation, adminUserId);
    if (!created) throw new NotFoundException('反馈不存在');
    return this.toCase(created);
  }

  async pageCases(page = 1, pageSize = 20) {
    const result = await this.repo.pageCases(page, pageSize);
    return { ...result, items: result.items.map((row) => this.toCase(row)) };
  }

  async pendingExportCases(): Promise<EvalCaseItem[]> {
    const rows = await this.repo.listCasesForExport();
    return rows.map((row) => this.toCase(row));
  }

  async allCases(): Promise<EvalCaseItem[]> {
    const rows = await this.repo.listAllCases();
    return rows.map((row) => this.toCase(row));
  }

  async markExported(ids: string[], batch: string): Promise<void> {
    await this.repo.markExported(ids, batch);
  }

  private toAdminItem(row: FeedbackRow): AdminFeedbackItem {
    return {
      id: row.id,
      messageId: row.messageId,
      sessionId: row.sessionId,
      traceId: row.traceId,
      rating: row.rating === -1 ? -1 : 1,
      reason: row.reason,
      status: row.status,
      adminNote: row.adminNote,
      handledBy: row.handledBy,
      // 处理人是管理员 / 审核员，保留真实姓名便于追责；反馈用户仍然脱敏
      handledByName: row.handledByName,
      handledAt: row.handledAt,
      promotedCaseId: row.promotedCaseId,
      question: row.question,
      user: {
        username: maskUserLabel(row.username),
        realName: maskUserLabel(row.realName),
      },
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toDetail(row: FeedbackRow): AdminFeedbackDetail {
    return {
      ...this.toAdminItem(row),
      answer: row.answer,
      sources: row.sources,
    };
  }

  private toCase(row: EvalCaseRow): EvalCaseItem {
    return {
      id: row.id,
      feedbackId: row.feedbackId,
      messageId: row.messageId,
      question: row.question,
      answer: row.answer,
      answerable: row.answerable,
      goldDocTitles: row.goldDocTitles ?? [],
      keyPoints: row.keyPoints ?? [],
      mustNotContain: row.mustNotContain ?? [],
      exportBatch: row.exportBatch,
      exportedAt: row.exportedAt,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
    };
  }
}
