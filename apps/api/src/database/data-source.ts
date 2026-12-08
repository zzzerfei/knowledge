import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { DATABASE_ENTITIES } from './entities';

// CLI 不经过 Nest ConfigModule；用 Node 自带 .env 加载，已存在的环境变量优先
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

/**
 * TypeORM CLI 专用 DataSource。
 *
 * <p>应用本身仍由 `TypeOrmModule.forRootAsync` 建连接，`migrationsRun: false`；
 * 迁移只在部署 / 本地维护时显式执行。</p>
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  username: process.env.POSTGRES_USER ?? 'user',
  password: process.env.POSTGRES_PASSWORD ?? '123456',
  database: process.env.POSTGRES_DB ?? 'knowledge_hub',
  entities: DATABASE_ENTITIES,
  migrations: [join(__dirname, 'migrations/*{.ts,.js}')],
  synchronize: false,
  logging: false,
});
