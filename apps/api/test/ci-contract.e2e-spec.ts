import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../..');

function read(relative: string) {
  return readFileSync(path.resolve(repoRoot, relative), 'utf8');
}

describe('CI / workspace 契约', () => {
  it('根 workspace 与根脚本存在', () => {
    expect(existsSync(path.resolve(repoRoot, 'pnpm-workspace.yaml'))).toBe(true);
    const pkg = JSON.parse(read('package.json')) as {
      scripts: Record<string, string>;
    };
    for (const script of [
      'install',
      'dev',
      'build',
      'typecheck',
      'lint',
      'test',
      'openapi:generate',
      'openapi:check',
      'check:file-size',
    ]) {
      if (script === 'install') continue; // pnpm 内置命令
      expect(pkg.scripts[script]).toBeTruthy();
    }
  });

  it('CI 跑 install / typecheck / lint / test / build / OpenAPI / 行数门禁', () => {
    const workflow = read('.github/workflows/ci.yml');
    for (const step of [
      'pnpm install --frozen-lockfile',
      'pnpm typecheck',
      'pnpm lint',
      'pnpm test',
      'pnpm test:e2e',
      'pnpm build',
      'pnpm openapi:check',
      'pnpm check:file-size',
    ]) {
      expect(workflow).toContain(step);
    }
  });

  it('500 行门禁自测：501 行被拦截、短文件放行', () => {
    const output = execFileSync(
      process.execPath,
      ['scripts/check-file-size.mjs', '--self-test'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(output).toContain('self-test passed');
  });
});
