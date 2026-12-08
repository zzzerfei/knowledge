/**
 * BOT-7 前置数据：给 bot-a 造一条带 trace_id 的点踩反馈。
 *
 * 只用于本机/CI 的真实栈 BOT，不注册到应用路由。脚本可重复执行：
 * 先删除 bot-a 名下的同标题种子会话（消息、反馈、评测用例级联删除），再重建。
 *
 * 用法：
 *   node apps/api/scripts/seed-bot-feedback.mjs
 *   BOT_DOC_ID=... BOT_DOC_TITLE=... node apps/api/scripts/seed-bot-feedback.mjs
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const SESSION_TITLE = 'BOT 反馈种子';
const QUESTION = 'BOT 反馈：上线灰度谁负责？';
const ANSWER = 'BOT 反馈回答：上线灰度由李明负责，窗口是周三。';
const REASON = 'BOT 反馈：回答缺少团队文档引用';

function loadDotEnv() {
  const file = fileURLToPath(new URL('../.env', import.meta.url));
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function nextId() {
  return (BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))).toString();
}

loadDotEnv();

const client = new pg.Client({
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  user: process.env.POSTGRES_USER ?? 'user',
  password: process.env.POSTGRES_PASSWORD ?? '123456',
  database: process.env.POSTGRES_DB ?? 'knowledge_hub',
});

await client.connect();
try {
  const userRows = await client.query(
    `SELECT id::text AS id FROM kh_user
      WHERE username = 'bot-a' AND deleted = false
      LIMIT 1`,
  );
  const user = userRows.rows[0];
  if (!user) {
    throw new Error('找不到 bot-a，请先运行 BOT-1 的 seed（或先执行 test:e2e:bot 的 seed 阶段）');
  }

  await client.query(
    `DELETE FROM kh_ai_session WHERE user_id = $1 AND title = $2`,
    [user.id, SESSION_TITLE],
  );

  const sessionId = nextId();
  const userMessageId = nextId();
  const assistantMessageId = nextId();
  const feedbackId = nextId();
  const traceId = randomBytes(16).toString('hex');
  const docId = process.env.BOT_DOC_ID ? String(process.env.BOT_DOC_ID) : null;
  const docTitle = process.env.BOT_DOC_TITLE ?? 'BOT 团队A文档';
  const sources = docId
    ? [
        {
          index: 1,
          documentId: docId,
          documentTitle: docTitle,
          heading: null,
          excerpt: '上线灰度由李明负责，窗口是周三。',
          score: 1,
        },
      ]
    : [];

  await client.query(
    `INSERT INTO kh_ai_session (id, user_id, title) VALUES ($1, $2, $3)`,
    [sessionId, user.id, SESSION_TITLE],
  );
  await client.query(
    `INSERT INTO kh_ai_message
       (id, session_id, role, content, sources, trace_id, created_at)
     VALUES
       ($1, $2, 'user', $3, NULL, $4, NOW() - INTERVAL '1 second'),
       ($5, $2, 'assistant', $6, $7::jsonb, $4, NOW())`,
    [
      userMessageId,
      sessionId,
      QUESTION,
      traceId,
      assistantMessageId,
      ANSWER,
      JSON.stringify(sources),
    ],
  );
  await client.query(
    `INSERT INTO kh_ai_feedback
       (id, message_id, session_id, trace_id, user_id, rating, reason, status)
     VALUES ($1, $2, $3, $4, $5, -1, $6, 'open')`,
    [
      feedbackId,
      assistantMessageId,
      sessionId,
      traceId,
      user.id,
      REASON,
    ],
  );

  console.log(
    JSON.stringify({
      sessionId,
      userMessageId,
      assistantMessageId,
      feedbackId,
      traceId,
    }),
  );
} finally {
  await client.end();
}
