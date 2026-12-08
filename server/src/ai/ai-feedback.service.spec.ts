import { NotFoundException } from '@nestjs/common';
import { AiFeedbackService } from './ai-feedback.service';
import type {
  EvalCaseRow,
  FeedbackRepository,
  FeedbackRow,
} from './feedback.repository';

function feedbackRow(overrides: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id: 'f1',
    messageId: 'm1',
    sessionId: 's1',
    traceId: 'trace-1',
    userId: 'u1',
    username: 'bot-a',
    realName: 'BOT 成员 A',
    rating: -1,
    reason: '引用不完整',
    status: 'open',
    adminNote: null,
    handledBy: null,
    handledByName: null,
    handledAt: null,
    promotedCaseId: null,
    question: '上线灰度谁负责？',
    answer: '李明负责窗口。',
    sources: [
      {
        index: 1,
        documentId: 'd1',
        documentTitle: '发布流程',
        heading: null,
        excerpt: '李明负责',
        score: 1,
      },
    ],
    createdAt: new Date('2026-12-09T08:00:00Z'),
    updatedAt: new Date('2026-12-09T08:00:00Z'),
    ...overrides,
  };
}

function caseRow(overrides: Partial<EvalCaseRow> = {}): EvalCaseRow {
  return {
    id: 'c1',
    feedbackId: 'f1',
    messageId: 'm1',
    question: '上线灰度谁负责？',
    answer: '李明负责窗口。',
    answerable: true,
    goldDocTitles: ['发布流程'],
    keyPoints: ['李明'],
    mustNotContain: [],
    exportBatch: null,
    exportedAt: null,
    createdBy: 'admin',
    createdAt: new Date('2026-12-09T09:00:00Z'),
    updatedAt: new Date('2026-12-09T09:00:00Z'),
    ...overrides,
  };
}

describe('AiFeedbackService', () => {
  let repo: Record<string, jest.Mock>;
  let service: AiFeedbackService;

  beforeEach(() => {
    repo = {
      findOwnedAssistantMessage: jest.fn(),
      findOwnedSession: jest.fn(),
      listSessionFeedback: jest.fn(),
      upsertFeedback: jest.fn(),
      deleteFeedback: jest.fn(),
      pageFeedback: jest.fn(),
      getFeedback: jest.fn(),
      updateTriage: jest.fn(),
      findCaseByFeedback: jest.fn(),
      promote: jest.fn(),
      pageCases: jest.fn(),
      listCasesForExport: jest.fn(),
      markExported: jest.fn(),
    };
    service = new AiFeedbackService(
      repo as unknown as FeedbackRepository,
    );
  });

  describe('员工反馈', () => {
    it('upsert 只允许自己的 assistant 消息，并复制 trace_id', async () => {
      repo.findOwnedAssistantMessage.mockResolvedValue({
        id: 'm1',
        sessionId: 's1',
        traceId: 'trace-1',
      });

      const result = await service.upsert('u1', 'm1', -1, '  引用不完整  ');

      expect(result).toEqual({
        messageId: 'm1',
        rating: -1,
        reason: '引用不完整',
      });
      expect(repo.findOwnedAssistantMessage).toHaveBeenCalledWith('u1', 'm1');
      expect(repo.upsertFeedback).toHaveBeenCalledWith({
        userId: 'u1',
        messageId: 'm1',
        sessionId: 's1',
        traceId: 'trace-1',
        rating: -1,
        reason: '引用不完整',
      });
    });

    it('评价别人的消息返回 404，不写库', async () => {
      repo.findOwnedAssistantMessage.mockResolvedValue(null);

      await expect(service.upsert('u1', 'm2', 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.upsertFeedback).not.toHaveBeenCalled();
    });

    it('remove 同样校验消息归属', async () => {
      repo.findOwnedAssistantMessage.mockResolvedValue(null);

      await expect(service.remove('u1', 'm2')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.deleteFeedback).not.toHaveBeenCalled();
    });

    it('listForSession 校验会话归属并回填评分', async () => {
      repo.findOwnedSession.mockResolvedValue({ id: 's1' });
      repo.listSessionFeedback.mockResolvedValue([
        { messageId: 'm1', rating: -1, reason: '引用不完整' },
        { messageId: 'm2', rating: 1, reason: null },
      ]);

      const result = await service.listForSession('u1', 's1');

      expect(result).toEqual([
        { messageId: 'm1', rating: -1, reason: '引用不完整' },
        { messageId: 'm2', rating: 1, reason: null },
      ]);
    });

    it('listForSession 对不属于自己的会话返回 404', async () => {
      repo.findOwnedSession.mockResolvedValue(null);

      await expect(service.listForSession('u1', 's2')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(repo.listSessionFeedback).not.toHaveBeenCalled();
    });
  });

  describe('管理端', () => {
    it('详情对用户信息脱敏，并保留问题、回答、引用和 trace', async () => {
      repo.getFeedback.mockResolvedValue(feedbackRow());

      const detail = await service.detail('f1');

      expect(detail.user).toEqual({
        username: 'b***a',
        realName: 'B***A',
      });
      expect(detail.question).toBe('上线灰度谁负责？');
      expect(detail.answer).toBe('李明负责窗口。');
      expect(detail.sources).toHaveLength(1);
      expect(detail.traceId).toBe('trace-1');
    });

    it('重复提交相同处理状态和备注是幂等的', async () => {
      repo.getFeedback.mockResolvedValue(
        feedbackRow({ status: 'triaged', adminNote: '已处理' }),
      );

      const detail = await service.triage(
        'f1',
        { status: 'triaged', adminNote: '已处理' },
        'admin',
      );

      expect(detail.status).toBe('triaged');
      expect(repo.updateTriage).not.toHaveBeenCalled();
    });

    it('状态变化时写入处理人、处理时间和备注', async () => {
      repo.getFeedback
        .mockResolvedValueOnce(feedbackRow())
        .mockResolvedValueOnce(
          feedbackRow({
            status: 'triaged',
            adminNote: '已补充引用',
            handledBy: 'admin',
            handledAt: new Date('2026-12-09T09:00:00Z'),
          }),
        );

      const detail = await service.triage(
        'f1',
        { status: 'triaged', adminNote: '已补充引用' },
        'admin',
      );

      expect(repo.updateTriage).toHaveBeenCalledWith({
        id: 'f1',
        status: 'triaged',
        adminNote: '已补充引用',
        handledBy: 'admin',
      });
      expect(detail.status).toBe('triaged');
    });

    it('已提升的反馈直接返回已有用例，不重复创建', async () => {
      repo.getFeedback.mockResolvedValue(
        feedbackRow({ promotedCaseId: 'c1' }),
      );
      repo.findCaseByFeedback.mockResolvedValue(caseRow());

      const result = await service.promote(
        'f1',
        { answerable: true, goldDocTitles: ['发布流程'] },
        'admin',
      );

      expect(result.id).toBe('c1');
      expect(repo.promote).not.toHaveBeenCalled();
    });

    it('提升时归一化期望并写入评测用例', async () => {
      repo.getFeedback.mockResolvedValue(feedbackRow());
      repo.promote.mockResolvedValue(caseRow());

      const result = await service.promote(
        'f1',
        {
          answerable: true,
          goldDocTitles: [' 发布流程 ', '发布流程'],
          keyPoints: [' 李明 '],
          mustNotContain: [],
        },
        'admin',
      );

      expect(repo.promote).toHaveBeenCalledWith(
        'f1',
        {
          answerable: true,
          goldDocTitles: ['发布流程'],
          keyPoints: ['李明'],
          mustNotContain: [],
        },
        'admin',
      );
      expect(result).toEqual(
        expect.objectContaining({
          id: 'c1',
          feedbackId: 'f1',
          answerable: true,
          goldDocTitles: ['发布流程'],
        }),
      );
    });

    it('列表返回脱敏用户，不泄漏原始用户名', async () => {
      repo.pageFeedback.mockResolvedValue({
        items: [feedbackRow()],
        total: 1,
        page: 1,
        pageSize: 20,
      });

      const result = await service.page({ page: 1 });

      expect(result.items[0].user).toEqual({
        username: 'b***a',
        realName: 'B***A',
      });
      expect(result.total).toBe(1);
    });
  });
});
