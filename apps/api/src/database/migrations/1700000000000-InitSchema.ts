import { MigrationInterface, QueryRunner } from 'typeorm';
import { readInitSchemaSql } from '../migration-sql';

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
 * 基线：新环境执行 schema + bootstrap 参考数据。
 * 不执行 dev seed，因此不会自动出现 admin / reviewer / user 测试账号。
 */
export class InitSchema1700000000000 implements MigrationInterface {
  name = 'InitSchema1700000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readInitSchemaSql());
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DROP_ALL);
  }
}
