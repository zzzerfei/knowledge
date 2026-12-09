import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** SQL 文件放在 apps/api/migrations；源码与 dist 下相对路径一致 */
const SQL_DIR = resolve(__dirname, '../../migrations');
const INIT_DIR = resolve(__dirname, '../../init-scripts/postgresql');

export function readMigrationSql(name: string): string {
  return readFileSync(resolve(SQL_DIR, name), 'utf8');
}

/** 新环境基线：只建表 + 系统参考数据，不执行 99-dev-seed.sql */
export function readInitSchemaSql(): string {
  return [
    readFileSync(resolve(INIT_DIR, '01-schema.sql'), 'utf8'),
    readFileSync(resolve(INIT_DIR, '02-bootstrap.sql'), 'utf8'),
  ].join('\n\n');
}
