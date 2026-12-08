import { MigrationInterface, QueryRunner } from 'typeorm';
import { readMigrationSql } from '../migration-sql';

export class LibraryTeam1700000000002 implements MigrationInterface {
  name = 'LibraryTeam1700000000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(readMigrationSql('20261207_library_team.sql'));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS kh_library_team CASCADE');
  }
}
