import { MigrationInterface, QueryRunner } from 'typeorm';
import { readMigrationSql } from '../migration-sql';

const DOWN = `
DROP TABLE IF EXISTS kh_ai_call_log CASCADE;
DROP TABLE IF EXISTS kh_chat_trace_span CASCADE;
DROP TABLE IF EXISTS kh_pipeline_task CASCADE;
ALTER TABLE kh_ai_message DROP COLUMN IF EXISTS meta;
`;

export class Telemetry1700000000005 implements MigrationInterface {
  name = 'Telemetry1700000000005';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readMigrationSql('20261209_telemetry.sql'));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
