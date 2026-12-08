import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** SQL 文件放在 apps/api/migrations；源码与 dist 下相对路径一致 */
const SQL_DIR = resolve(__dirname, '../../migrations');
const INIT_SQL = resolve(
  __dirname,
  '../../init-scripts/postgresql/init.sql',
);

export function readMigrationSql(name: string): string {
  return readFileSync(resolve(SQL_DIR, name), 'utf8');
}

export function readInitSql(): string {
  return readFileSync(INIT_SQL, 'utf8');
}
