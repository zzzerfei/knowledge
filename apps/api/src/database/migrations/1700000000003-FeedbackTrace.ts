import { MigrationInterface, QueryRunner } from 'typeorm';
import { readMigrationSql } from '../migration-sql';

export class FeedbackTrace1700000000003 implements MigrationInterface {
  name = 'FeedbackTrace1700000000003';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readMigrationSql('20261208_feedback_trace.sql'));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS kh_ai_feedback CASCADE');
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_kh_ai_message_trace_id',
    );
    await queryRunner.query(
      'ALTER TABLE kh_ai_message DROP COLUMN IF EXISTS trace_id',
    );
  }
}
