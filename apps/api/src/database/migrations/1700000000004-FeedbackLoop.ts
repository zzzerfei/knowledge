import { MigrationInterface, QueryRunner } from 'typeorm';
import { readMigrationSql } from '../migration-sql';

const DOWN = `
DROP TABLE IF EXISTS kh_eval_case CASCADE;
DROP INDEX IF EXISTS idx_kh_ai_feedback_status;
DROP INDEX IF EXISTS idx_kh_ai_feedback_rating;
DROP INDEX IF EXISTS idx_kh_ai_feedback_trace;
ALTER TABLE kh_ai_feedback DROP COLUMN IF EXISTS status;
ALTER TABLE kh_ai_feedback DROP COLUMN IF EXISTS admin_note;
ALTER TABLE kh_ai_feedback DROP COLUMN IF EXISTS handled_by;
ALTER TABLE kh_ai_feedback DROP COLUMN IF EXISTS handled_at;
ALTER TABLE kh_ai_feedback DROP COLUMN IF EXISTS promoted_case_id;
DELETE FROM kh_role_permission
 WHERE id IN (
   4100000000000000012, 4100000000000000013,
   4100000000000000014, 4100000000000000015
 );
DELETE FROM kh_permission
 WHERE id IN (4000000000000000051, 4000000000000000052);
`;

export class FeedbackLoop1700000000004 implements MigrationInterface {
  name = 'FeedbackLoop1700000000004';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readMigrationSql('20261209_feedback_loop.sql'));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
