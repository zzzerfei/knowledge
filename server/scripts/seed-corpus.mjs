#!/usr/bin/env node
/**
 * 技术语料批量导入：读取 scripts/corpus/**\/*.md，走「草稿 → 提交审核 → 审核通过 → 发布」。
 *
 * 用法：
 *   node scripts/seed-corpus.mjs                # 全量导入
 *   node scripts/seed-corpus.mjs --dir=vue      # 只导某个子目录
 *   node scripts/seed-corpus.mjs --limit=5      # 先试 5 篇
 *   node scripts/seed-corpus.mjs --dry-run      # 只解析，不请求
 *
 * 幂等：同名文档已存在则跳过，并补一次审核，避免上次中断的文档永远进不了索引。
 * 前置：server 已启动（默认 http://localhost:3000），admin / reviewer 可登录。
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORPUS_ROOT = path.join(__dirname, "corpus");

const BASE = process.env.KH_BASE_URL || "http://localhost:3000";
const ADMIN = { username: process.env.KH_ADMIN_USER || "admin", password: process.env.KH_ADMIN_PASS || "123456" };
const REVIEWER = { username: process.env.KH_REVIEWER_USER || "reviewer", password: process.env.KH_REVIEWER_PASS || "123456" };

/** front-matter 的 category 字段 → 分类名；不存在的分类会自动建在「技术文档」下。 */
const CATEGORY_NAME = {
  llm: "大模型",
  agent: "Agent 开发",
  vue: "前端",
};

const args = process.argv.slice(2);
const onlyDir = args.find((arg) => arg.startsWith("--dir="))?.split("=")[1];
const limitArg = args.find((arg) => arg.startsWith("--limit="))?.split("=")[1];
const LIMIT = limitArg ? Number(limitArg) : Infinity;
const DRY_RUN = args.includes("--dry-run");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function login(account) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(account),
  });
  if (!res.ok) throw new Error(`登录失败 ${account.username}: ${res.status}`);
  const body = await res.json();
  return body.accessToken;
}

async function api(token, requestPath, options = {}) {
  const res = await fetch(`${BASE}${requestPath}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`${options.method || "GET"} ${requestPath} → ${res.status} ${text}`);
  }
  return body;
}

async function listMarkdown(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listMarkdown(full)));
    else if (entry.name.endsWith(".md")) files.push(full);
  }
  return files.sort();
}

/** 只解析最简单的 key: value front-matter，不引第三方依赖。 */
function parseFrontMatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return null;
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    const value = line
      .slice(index + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    meta[key] = value;
  }
  return { meta, content: raw.slice(match[0].length).trim() };
}

async function loadDocs() {
  const files = await listMarkdown(CORPUS_ROOT);
  const docs = [];
  const problems = [];
  for (const file of files) {
    const relative = path.relative(CORPUS_ROOT, file);
    if (onlyDir && !relative.startsWith(`${onlyDir}${path.sep}`) && relative !== `${onlyDir}.md`) {
      continue;
    }
    const parsed = parseFrontMatter(await readFile(file, "utf8"));
    if (!parsed) {
      problems.push(`${relative}：缺少 front-matter`);
      continue;
    }
    const { title, category, tags, summary } = parsed.meta;
    if (!title || !category) {
      problems.push(`${relative}：title 或 category 为空`);
      continue;
    }
    if (!CATEGORY_NAME[category]) {
      problems.push(`${relative}：未知 category=${category}`);
      continue;
    }
    if (parsed.content.length < 200) {
      problems.push(`${relative}：正文过短（${parsed.content.length} 字）`);
      continue;
    }
    docs.push({
      file: relative,
      title,
      category,
      tags: tags || "",
      summary: summary || "",
      content: parsed.content,
    });
  }
  return { docs, problems, files: files.length };
}

async function resolveCategories(adminToken) {
  const list = await api(adminToken, "/categories/list");
  const items = Array.isArray(list) ? list : list.items ?? list.list ?? [];
  const byName = new Map(items.map((item) => [item.name, item.id]));
  const rootId = byName.get("技术文档");

  const resolved = {};
  for (const [key, name] of Object.entries(CATEGORY_NAME)) {
    const existing = byName.get(name);
    if (existing) {
      resolved[key] = existing;
      continue;
    }
    const created = await api(adminToken, "/categories", {
      method: "POST",
      body: JSON.stringify({
        name,
        parentId: rootId ? String(rootId) : undefined,
        sort: 30,
        description: "技术语料（评测 / 演示）",
      }),
    });
    resolved[key] = created.id ?? created;
    console.log(`新建分类：${name}（${resolved[key]}）`);
  }
  return resolved;
}

async function approveFor(reviewerToken, documentId) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const page = await api(
      reviewerToken,
      "/documents/reviews/tasks?status=pending&pageSize=100",
    );
    const items = page.items ?? page.list ?? page ?? [];
    const task = items.find((item) => item.documentId === documentId);
    if (task) {
      await api(reviewerToken, `/documents/reviews/tasks/${task.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ reviewComment: "技术语料，批量导入" }),
      });
      return true;
    }
    await sleep(800);
  }
  return false;
}

async function main() {
  const { docs, problems, files } = await loadDocs();
  console.log(`语料目录：${CORPUS_ROOT}`);
  console.log(`扫描 ${files} 个 Markdown，有效 ${docs.length} 篇（limit=${LIMIT}）`);
  for (const problem of problems) console.warn(`跳过 ${problem}`);
  if (!docs.length) {
    console.error("没有可导入的文档，检查 front-matter 是否齐全");
    process.exit(1);
  }
  if (DRY_RUN) {
    for (const doc of docs.slice(0, 20)) {
      console.log(`- [${doc.category}] ${doc.title}（${doc.content.length} 字）`);
    }
    return;
  }

  const adminToken = await login(ADMIN);
  const reviewerToken = await login(REVIEWER);
  const categoryIds = await resolveCategories(adminToken);

  let created = 0;
  let skipped = 0;
  let failed = 0;
  let index = 0;

  for (const doc of docs.slice(0, LIMIT)) {
    index += 1;
    const prefix = `[${index}/${Math.min(docs.length, LIMIT)}]`;
    try {
      const existing = await api(
        adminToken,
        `/documents?title=${encodeURIComponent(doc.title)}&pageSize=5`,
      );
      const found = existing.items?.find((item) => item.title === doc.title);
      if (found) {
        const approved = found.status !== 1 && (await approveFor(reviewerToken, found.id));
        console.log(`${prefix} 跳过（已存在）：${doc.title}${approved ? "，已补审核" : ""}`);
        skipped += 1;
        continue;
      }

      const draft = await api(adminToken, "/documents", {
        method: "POST",
        body: JSON.stringify({
          title: doc.title,
          content: doc.content,
          summary: doc.summary,
          categoryId: categoryIds[doc.category],
          tags: doc.tags,
          status: 0,
          isPublic: true,
        }),
      });
      await api(adminToken, `/documents/${draft.id}/reviews/submit`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const approved = await approveFor(reviewerToken, draft.id);
      if (!approved) throw new Error("审核任务未找到");
      console.log(`${prefix} 已发布：${doc.title}`);
      created += 1;
    } catch (error) {
      failed += 1;
      console.error(`${prefix} 失败：${doc.title} → ${error.message}`);
    }
  }

  console.log(
    `\n完成：新建 ${created} 篇，跳过 ${skipped} 篇，失败 ${failed} 篇。`,
  );
  console.log("索引为异步构建，稍后用 ES / Neo4j 计数或 eval 命令确认。");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
