#!/usr/bin/env node
/**
 * 500 行上限：只检查相对 base 新增 / 修改的代码文件。
 *
 * - 存量超限文件走 file-size-allowlist.txt；
 * - 新文件即使路径在 allowlist 里也会被检查（防止新增文件绕过）；
 * - --self-test 用临时文件验证拦截逻辑；
 * - 无 git base（浅克隆）时退回检查工作区改动。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const LIMIT = 500;
const ALLOWLIST = process.env.FILE_SIZE_ALLOWLIST
  ? path.resolve(process.env.FILE_SIZE_ALLOWLIST)
  : path.resolve('scripts/file-size-allowlist.txt');
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SELF_TEST = process.argv.includes('--self-test');

function git(args, allowFailure = false) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (error) {
    if (allowFailure) return '';
    throw error;
  }
}

function loadAllowlist() {
  if (!existsSync(ALLOWLIST)) return new Set();
  return new Set(
    readFileSync(ALLOWLIST, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#')),
  );
}

function changedFiles(base) {
  if (base) {
    return git(['diff', '--name-only', '--diff-filter=AM', base])
      .split(/\r?\n/)
      .filter(Boolean);
  }
  return git(['status', '--porcelain'])
    .split(/\r?\n/)
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
}

function resolveBase() {
  if (process.env.FILE_SIZE_BASE) return process.env.FILE_SIZE_BASE;
  for (const candidate of ['origin/main', 'origin/master', 'main', 'master', 'HEAD~1']) {
    if (git(['rev-parse', '--verify', candidate], true)) return candidate;
  }
  return '';
}

function countLines(file) {
  const text = readFileSync(file, 'utf8');
  if (!text) return 0;
  return text.endsWith('\n')
    ? text.split('\n').length - 1
    : text.split('\n').length;
}

function existedAtBase(base, file) {
  if (!base) return false;
  try {
    execFileSync('git', ['cat-file', '-e', `${base}:${file}`], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function checkFiles(files, base, allowlist) {
  const violations = [];
  for (const file of files) {
    if (!CODE_EXTENSIONS.has(path.extname(file))) continue;
    if (!existsSync(file)) continue;
    if (allowlist.has(file) && existedAtBase(base, file)) continue;
    const lines = countLines(file);
    if (lines > LIMIT) violations.push({ file, lines });
  }
  return violations;
}

if (SELF_TEST) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'kh-size-'));
  const big = path.join(root, 'big.ts');
  const small = path.join(root, 'small.ts');
  writeFileSync(big, `${Array.from({ length: LIMIT + 1 }, () => 'x').join('\n')}\n`);
  writeFileSync(small, 'x\n');
  const violations = checkFiles(
    [big, small],
    '',
    new Set(),
  );
  if (violations.length !== 1 || violations[0].file !== big) {
    console.error('file-size self-test FAILED', violations);
    process.exit(1);
  }
  console.log('file-size self-test passed（501 行被拦截，短文件放行）');
  process.exit(0);
}

const base = resolveBase();
const allowlist = loadAllowlist();
const violations = checkFiles(changedFiles(base), base, allowlist);

if (violations.length) {
  console.error(`文件超过 ${LIMIT} 行（base=${base || 'working tree'}）：`);
  for (const item of violations) {
    console.error(`  ${item.lines}  ${item.file}`);
  }
  console.error('请拆分职责；存量文件只能走 allowlist，新文件不得加入。');
  process.exit(1);
}

console.log(`file-size ok（base=${base || 'working tree'}）`);
