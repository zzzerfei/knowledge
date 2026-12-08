import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { nextSnowflakeId } from '../common/snowflake-id';
import type { FeedbackStatus } from './entities/ai-feedback.entity';
import type { ChatSource } from './chat.types';

export type FeedbackListQuery = {
  page?: number;
  pageSize?: number;
  rating?: 1 | -1;
  status?: FeedbackStatus;
  from?: string;
  to?: string;
  libraryId?: string;
};

export type FeedbackRow = {
  id: string;
  messageId: string;
  sessionId: string;
  traceId: string | null;
  userId: string;
  username: string | null;
  realName: string | null;
  rating: number;
  reason: string | null;
  status: FeedbackStatus;
  adminNote: string | null;
  handledBy: string | null;
  handledByName: string | null;
  handledAt: Date | null;
  promotedCaseId: string | null;
  question: string | null;
  answer: string | null;
  sources: ChatSource[] | null;
  createdAt: Date;
  updatedAt: Date;
};

export type EvalCaseRow = {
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
  updatedAt: Date;
};

export type FeedbackCaseExpectation = {
  answerable: boolean;
  goldDocTitles: string[];
  keyPoints: string[];
  mustNotContain: string[];
};

const PAGE_SIZE_MAX = 100;

const CASE_COLUMNS = `
  c.id::text AS id,
  c.feedback_id::text AS "feedbackId",
  c.message_id::text AS "messageId",
  c.question,
  c.answer,
  c.answerable,
  c.gold_doc_titles AS "goldDocTitles",
  c.key_points AS "keyPoints",
  c.must_not_contain AS "mustNotContain",
  c.export_batch AS "exportBatch",
  c.exported_at AS "exportedAt",
  c.created_by::text AS "createdBy",
  c.created_at AS "createdAt",
  c.updated_at AS "updatedAt"`;

const FEEDBACK_SELECT = `
  f.id::text AS id,
  f.message_id::text AS "messageId",
  f.session_id::text AS "sessionId",
  f.trace_id AS "traceId",
  f.user_id::text AS "userId",
  u.username,
  u.real_name AS "realName",
  f.rating,
  f.reason,
  f.status,
  f.admin_note AS "adminNote",
  f.handled_by::text AS "handledBy",
  hb.username AS "handledByName",
  f.handled_at AS "handledAt",
  f.promoted_case_id::text AS "promotedCaseId",
  (SELECT u2.content
     FROM kh_ai_message u2
    WHERE u2.session_id = f.session_id
      AND u2.role = 'user'
      AND u2.created_at <= m.created_at
    ORDER BY u2.created_at DESC, u2.id DESC
    LIMIT 1) AS question,
  f.created_at AS "createdAt",
  f.updated_at AS "updatedAt"`;

/**
 * 反馈 / 评测用例的唯一数据库入口。
 *
 * <p>员工侧只查自己的会话；管理端查询、状态流转和提升都在这里完成，
 * service 只做规则与输出整形。SQL 全部使用参数，不拼接用户输入。</p>
 */
@Injectable()
export class FeedbackRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** 只允许评价自己会话里的 assistant 消息 */
  async findOwnedAssistantMessage(
    userId: string,
    messageId: string,
  ): Promise<{ id: string; sessionId: string; traceId: string | null } | null> {
    const rows = (await this.dataSource.query(
      `SELECT m.id::text AS id,
              m.session_id::text AS "sessionId",
              m.trace_id AS "traceId"
         FROM kh_ai_message m
         JOIN kh_ai_session s ON s.id = m.session_id
        WHERE m.id = $1 AND m.role = 'assistant' AND s.user_id = $2
        LIMIT 1`,
      [messageId, userId],
    )) as Array<{ id: string; sessionId: string; traceId: string | null }>;
    return rows[0] ?? null;
  }

  async findOwnedSession(
    userId: string,
    sessionId: string,
  ): Promise<{ id: string } | null> {
    const rows = (await this.dataSource.query(
      `SELECT id::text AS id
         FROM kh_ai_session
        WHERE id = $1 AND user_id = $2
        LIMIT 1`,
      [sessionId, userId],
    )) as Array<{ id: string }>;
    return rows[0] ?? null;
  }

  async listSessionFeedback(
    userId: string,
    sessionId: string,
  ): Promise<Array<{ messageId: string; rating: number; reason: string | null }>> {
    return (await this.dataSource.query(
      `SELECT f.message_id::text AS "messageId", f.rating, f.reason
         FROM kh_ai_feedback f
         JOIN kh_ai_session s ON s.id = f.session_id
        WHERE f.session_id = $1 AND f.user_id = $2 AND s.user_id = $2
        ORDER BY f.created_at ASC`,
      [sessionId, userId],
    )) as Array<{ messageId: string; rating: number; reason: string | null }>;
  }

  async upsertFeedback(input: {
    userId: string;
    messageId: string;
    sessionId: string;
    traceId: string | null;
    rating: 1 | -1;
    reason: string | null;
  }): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO kh_ai_feedback
         (id, message_id, session_id, trace_id, user_id, rating, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
       ON CONFLICT (message_id, user_id)
       DO UPDATE SET rating = EXCLUDED.rating,
                     reason = EXCLUDED.reason,
                     updated_at = NOW()`,
      [
        nextSnowflakeId(),
        input.messageId,
        input.sessionId,
        input.traceId,
        input.userId,
        input.rating,
        input.reason,
      ],
    );
  }

  async deleteFeedback(userId: string, messageId: string): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM kh_ai_feedback
        WHERE message_id = $1 AND user_id = $2`,
      [messageId, userId],
    );
  }

  async pageFeedback(query: FeedbackListQuery): Promise<{
    items: FeedbackRow[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, query.pageSize ?? 20));
    const params: unknown[] = [];
    const where: string[] = ['1 = 1'];
    const bind = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (query.rating != null) where.push(`f.rating = ${bind(query.rating)}`);
    if (query.status) where.push(`f.status = ${bind(query.status)}`);
    if (query.from) where.push(`f.created_at >= ${bind(query.from)}`);
    if (query.to) where.push(`f.created_at <= ${bind(query.to)}`);
    if (query.libraryId) {
      where.push(`EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(m.sources, '[]'::jsonb)) AS src
          JOIN kh_document d ON d.id::text = src->>'documentId'
         WHERE d.library_id = ${bind(query.libraryId)}
      )`);
    }

    const whereSql = where.join(' AND ');
    const countRows = (await this.dataSource.query(
      `SELECT COUNT(*)::int AS total
         FROM kh_ai_feedback f
         JOIN kh_ai_message m ON m.id = f.message_id
        WHERE ${whereSql}`,
      params,
    )) as Array<{ total: number }>;

    const limit = bind(pageSize);
    const offset = bind((page - 1) * pageSize);
    const items = (await this.dataSource.query(
      `SELECT ${FEEDBACK_SELECT}
         FROM kh_ai_feedback f
         JOIN kh_ai_message m ON m.id = f.message_id
         LEFT JOIN kh_user u ON u.id = f.user_id
         LEFT JOIN kh_user hb ON hb.id = f.handled_by
        WHERE ${whereSql}
        ORDER BY f.created_at DESC, f.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
      params,
    )) as FeedbackRow[];

    return {
      items,
      total: countRows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async getFeedback(id: string): Promise<FeedbackRow | null> {
    const rows = (await this.dataSource.query(
      `SELECT ${FEEDBACK_SELECT},
              m.content AS answer,
              m.sources
         FROM kh_ai_feedback f
         JOIN kh_ai_message m ON m.id = f.message_id
         LEFT JOIN kh_user u ON u.id = f.user_id
         LEFT JOIN kh_user hb ON hb.id = f.handled_by
        WHERE f.id = $1
        LIMIT 1`,
      [id],
    )) as FeedbackRow[];
    return rows[0] ?? null;
  }

  async updateTriage(input: {
    id: string;
    status: FeedbackStatus;
    adminNote: string | null;
    handledBy: string;
  }): Promise<boolean> {
    const rows = (await this.dataSource.query(
      `UPDATE kh_ai_feedback
          SET status = $2::varchar,
              admin_note = $3,
              handled_by = CASE
                WHEN $2::varchar = 'open' THEN NULL
                ELSE COALESCE(handled_by, $4::bigint)
              END,
              handled_at = CASE
                WHEN $2::varchar = 'open' THEN NULL
                ELSE COALESCE(handled_at, NOW())
              END,
              updated_at = NOW()
        WHERE id = $1
        RETURNING id`,
      [input.id, input.status, input.adminNote, input.handledBy],
    )) as Array<{ id: string }>;
    return rows.length > 0;
  }

  async findCaseByFeedback(feedbackId: string): Promise<EvalCaseRow | null> {
    return this.findCaseByFeedbackWithManager(this.dataSource.manager, feedbackId);
  }

  /**
   * 提升为评测用例：反馈行加锁，已提升直接返回旧用例。
   * 并发下 feedback_id 唯一约束兜底，冲突时回读已有用例。
   */
  async promote(
    feedbackId: string,
    expectation: FeedbackCaseExpectation,
    createdBy: string,
  ): Promise<EvalCaseRow | null> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const existing = await this.findCaseByFeedbackWithManager(
          manager,
          feedbackId,
        );
        if (existing) return existing;

        const rows = (await manager.query(
          `SELECT f.id::text AS id,
                  f.message_id::text AS "messageId",
                  m.content AS answer,
                  (SELECT u2.content
                     FROM kh_ai_message u2
                    WHERE u2.session_id = f.session_id
                      AND u2.role = 'user'
                      AND u2.created_at <= m.created_at
                    ORDER BY u2.created_at DESC, u2.id DESC
                    LIMIT 1) AS question
             FROM kh_ai_feedback f
             JOIN kh_ai_message m ON m.id = f.message_id
            WHERE f.id = $1
            FOR UPDATE OF f`,
          [feedbackId],
        )) as Array<{
          id: string;
          messageId: string;
          answer: string | null;
          question: string | null;
        }>;
        const feedback = rows[0];
        if (!feedback) return null;

        const caseId = nextSnowflakeId();
        await manager.query(
          `INSERT INTO kh_eval_case
             (id, feedback_id, message_id, question, answer, answerable,
              gold_doc_titles, key_points, must_not_contain, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10)`,
          [
            caseId,
            feedback.id,
            feedback.messageId,
            feedback.question ?? '',
            feedback.answer ?? '',
            expectation.answerable,
            JSON.stringify(expectation.goldDocTitles),
            JSON.stringify(expectation.keyPoints),
            JSON.stringify(expectation.mustNotContain),
            createdBy,
          ],
        );
        await manager.query(
          `UPDATE kh_ai_feedback
              SET promoted_case_id = $2, updated_at = NOW()
            WHERE id = $1`,
          [feedback.id, caseId],
        );
        return this.findCaseByFeedbackWithManager(manager, feedback.id);
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return this.findCaseByFeedback(feedbackId);
      }
      throw error;
    }
  }

  async pageCases(
    page = 1,
    pageSize = 20,
  ): Promise<{ items: EvalCaseRow[]; total: number; page: number; pageSize: number }> {
    const safePage = Math.max(1, page);
    const safeSize = Math.min(PAGE_SIZE_MAX, Math.max(1, pageSize));
    const countRows = (await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM kh_eval_case`,
    )) as Array<{ total: number }>;
    const items = (await this.dataSource.query(
      `SELECT ${CASE_COLUMNS}
         FROM kh_eval_case c
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT $1 OFFSET $2`,
      [safeSize, (safePage - 1) * safeSize],
    )) as EvalCaseRow[];
    return {
      items,
      total: countRows[0]?.total ?? 0,
      page: safePage,
      pageSize: safeSize,
    };
  }

  /** 导出命令只取还没进过版本化数据集的用例 */
  async listCasesForExport(): Promise<EvalCaseRow[]> {
    return (await this.dataSource.query(
      `SELECT ${CASE_COLUMNS}
         FROM kh_eval_case c
        WHERE c.export_batch IS NULL
        ORDER BY c.created_at ASC, c.id ASC`,
    )) as EvalCaseRow[];
  }

  /** 导出文件是累积数据集：每次导出都带上历史用例，不能覆盖旧批次 */
  async listAllCases(): Promise<EvalCaseRow[]> {
    return (await this.dataSource.query(
      `SELECT ${CASE_COLUMNS}
         FROM kh_eval_case c
        ORDER BY c.created_at ASC, c.id ASC`,
    )) as EvalCaseRow[];
  }

  async markExported(ids: string[], batch: string): Promise<void> {
    if (!ids.length) return;
    await this.dataSource.query(
      `UPDATE kh_eval_case
          SET export_batch = $2, exported_at = NOW(), updated_at = NOW()
        WHERE id = ANY($1::bigint[])`,
      [ids, batch],
    );
  }

  private async findCaseByFeedbackWithManager(
    manager: EntityManager,
    feedbackId: string,
  ): Promise<EvalCaseRow | null> {
    const rows = (await manager.query(
      `SELECT ${CASE_COLUMNS}
         FROM kh_eval_case c
        WHERE c.feedback_id = $1
        LIMIT 1`,
      [feedbackId],
    )) as EvalCaseRow[];
    return rows[0] ?? null;
  }
}
