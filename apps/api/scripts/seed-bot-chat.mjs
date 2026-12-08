/**
 * BOT-10 前置：给 bot-a 造一条带引用的问答消息。
 *
 * 外部模型在 BOT 里不真实调用；消息由 fixture 落库，页面上的引用、点踩、反馈流程走真实接口。
 * 脚本可重复执行：先删除 bot-a 名下同标题会话（消息 / 反馈 / 用例级联删除），再重建。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const SESSION_TITLE = process.env.BOT_SESSION_TITLE ?? 'BOT 主链路问答';
const QUESTION =
  process.env.BOT_QUESTION ?? 'BOT 主链路：上线灰度谁负责？';
const ANSWER =
  process.env.BOT_ANSWER ??
  'BOT 主链路回答：上线灰度由李明负责，窗口是周三。[1]';
const DOC_ID = process.env.BOT_DOC_ID ? String(process.env.BOT_DOC_ID) : '';
const DOC_TITLE = process.env.BOT_DOC_TITLE ?? 'BOT 上传文档';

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
    throw new Error('找不到 bot-a，请先运行 BOT-1 的 seed');
  }
  if (!DOC_ID) {
    throw new Error('缺少 BOT_DOC_ID');
  }

  await client.query(
    `DELETE FROM kh_ai_session WHERE user_id = $1 AND title = $2`,
    [user.id, SESSION_TITLE],
  );

  const sessionId = nextId();
  const userMessageId = nextId();
  const assistantMessageId = nextId();
  const traceId = randomBytes(16).toString('hex');
  const sources = [
    {
      index: 1,
      documentId: DOC_ID,
      documentTitle: DOC_TITLE,
      heading: null,
      excerpt: '上线灰度由李明负责，窗口是周三。',
      score: 1,
    },
  ];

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

  console.log(
    JSON.stringify({
      sessionId,
      userMessageId,
      assistantMessageId,
      traceId,
    }),
  );
} finally {
  await client.end();
}
