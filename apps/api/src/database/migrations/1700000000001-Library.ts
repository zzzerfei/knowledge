import { MigrationInterface, QueryRunner } from 'typeorm';
import { readMigrationSql } from '../migration-sql';

export class Library1700000000001 implements MigrationInterface {
  name = 'Library1700000000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readMigrationSql('20261104_library.sql'));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS kh_library CASCADE');
  }
}
