import assert from 'node:assert/strict';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { AppDataSource } from '../src/database/data-source';
import { DATABASE_ENTITIES } from '../src/database/entities';

const TEST_DB = 'kh_migration_test';

const EXPECTED_TABLES = [
  'kh_ai_call_log',
  'kh_ai_feedback',
  'kh_ai_message',
  'kh_ai_session',
  'kh_chat_trace_span',
  'kh_document',
  'kh_document_review',
  'kh_eval_case',
  'kh_library',
  'kh_library_team',
  'kh_permission',
  'kh_pipeline_task',
  'kh_role',
  'kh_role_permission',
  'kh_team',
  'kh_team_member',
  'kh_user',
  'kh_user_permission',
  'kh_user_role',
];

function baseOptions(): PostgresConnectionOptions {
  return AppDataSource.options as PostgresConnectionOptions;
}

async function adminClient(database: string): Promise<Client> {
  const options = baseOptions();
  const client = new Client({
    host: options.host,
    port: options.port,
    user: options.username,
    password: options.password,
    database,
  });
  await client.connect();
  return client;
}

async function listTables(dataSource: DataSource): Promise<string[]> {
  const rows = (await dataSource.query(
    `SELECT table_name AS name
       FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`,
  )) as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

async function main() {
  assert(
    baseOptions().type === 'postgres',
    'migration 测试只支持 PostgreSQL',
  );

  const admin = await adminClient('postgres');
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  const dataSource = new DataSource({
    ...baseOptions(),
    database: TEST_DB,
    entities: DATABASE_ENTITIES,
    migrations: AppDataSource.options.migrations,
    synchronize: false,
    logging: false,
  });

  try {
    await dataSource.initialize();

    const applied = await dataSource.runMigrations();
    assert.equal(applied.length, 6, '空库应执行 6 个 migration');

    const tables = (await listTables(dataSource)).filter(
      (name) => name !== 'migrations',
    );
    assert.deepEqual(
      tables,
      [...EXPECTED_TABLES].sort(),
      'migration 后的表与 schema 应一致',
    );

    const counts = (await dataSource.query(
      `SELECT (SELECT count(*) FROM kh_user)::int AS users,
              (SELECT count(*) FROM kh_role)::int AS roles,
              (SELECT count(*) FROM kh_permission)::int AS permissions,
              (SELECT count(*) FROM kh_library)::int AS libraries`,
    )) as Array<{
      users: number;
      roles: number;
      permissions: number;
      libraries: number;
    }>;
    assert.equal(counts[0].users, 0, '新库不应有 demo 用户');
    assert.equal(counts[0].roles, 3, 'bootstrap 角色应为 3 个');
    assert.equal(counts[0].permissions, 19, 'bootstrap 权限应为 19 个');
    assert.equal(counts[0].libraries, 1, 'bootstrap 默认知识库应为 1 个');

    for (let i = 0; i < applied.length; i += 1) {
      await dataSource.undoLastMigration();
    }
    const remaining = (await listTables(dataSource)).filter(
      (name) => name !== 'migrations',
    );
    assert.deepEqual(remaining, [], 'revert 后不应残留业务表');

    const reapplied = await dataSource.runMigrations();
    assert.equal(reapplied.length, 6, 'revert 后应能重新执行 migration');
    console.log(
      JSON.stringify({
        applied: applied.map((migration) => migration.name),
        reverted: applied.length,
        reapplied: reapplied.length,
        tables: tables.length,
      }),
    );
  } finally {
    await dataSource.destroy().catch(() => undefined);
    const cleanup = await adminClient('postgres');
    await cleanup
      .query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`)
      .catch(() => undefined);
    await cleanup.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
