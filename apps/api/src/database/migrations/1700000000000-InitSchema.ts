import { MigrationInterface, QueryRunner } from 'typeorm';
import { readInitSql } from '../migration-sql';

const DROP_ALL = `
DROP TABLE IF EXISTS
  kh_ai_call_log,
  kh_chat_trace_span,
  kh_pipeline_task,
  kh_eval_case,
  kh_ai_feedback,
  kh_ai_message,
  kh_ai_session,
  kh_library_team,
  kh_library,
  kh_document_review,
  kh_document,
  kh_team_member,
  kh_team,
  kh_user_permission,
  kh_role_permission,
  kh_permission,
  kh_user_role,
  kh_user,
  kh_role
CASCADE;
`;

/**
 * 基线：新环境直接执行 init.sql 建全量结构。
 * init.sql 本身幂等，旧环境重复执行不会改数据。
 */
export class InitSchema1700000000000 implements MigrationInterface {
  name = 'InitSchema1700000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readInitSql());
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DROP_ALL);
  }
}
