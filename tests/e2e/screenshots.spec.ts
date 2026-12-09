import { mkdirSync } from 'node:fs';
import { test } from '@playwright/test';
import { uiLogin } from './phase-a-helpers';

const OUT = 'docs/assets';

/**
 * 只在需要截图时运行：
 *   KH_SCREENSHOTS=1 pnpm exec playwright test tests/e2e/screenshots.spec.ts
 * 普通 BOT 会 skip，不影响 10 条主链路用例。
 * 注意：截图流程会调真实模型（问答），不是 CI / BOT 的一部分。
 */
test('capture resume screenshots', async ({ page }) => {
  test.skip(!process.env.KH_SCREENSHOTS, 'set KH_SCREENSHOTS=1 to capture');
  test.setTimeout(240_000);
  mkdirSync(OUT, { recursive: true });

  // 1. 登录页：空表单
  await page.goto('/login');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/01-login.png`, fullPage: true });

  // 2. 管理员登录后的首页大盘
  await uiLogin(page, 'admin');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/02-dashboard.png`, fullPage: true });

  // 3. 知识库列表
  await page.goto('/libraries');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/03-libraries.png`, fullPage: true });

  // 4. 文档列表
  await page.goto('/documents');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/04-documents.png`, fullPage: true });

  // 5. 检索结果（真实后端 / ES）
  await page.goto('/search');
  await page.getByPlaceholder('输入关键词，检索你有权限的文档').fill('差旅');
  await page.getByRole('button', { name: /搜\s*索/ }).click();
  await page.waitForSelector('.kh-hit', { timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/05-search.png`, fullPage: true });

  // 6. 真实问答 + 引用（会调真实模型，耗时取决于 Key / 模型）
  await page.goto('/chat');
  await page
    .getByPlaceholder('例如：上线前如何做金丝雀验证？')
    .fill('在外地住酒店的钱最多能报多少？');
  await page.getByRole('button', { name: /发\s*送/ }).click();
  await page.waitForSelector('.kh-cite', { timeout: 120_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/06-chat-citation.png`, fullPage: true });

  // 7. 管理端反馈（保留真实的“金丝雀”反馈，不截 BOT 测试数据）
  await page.goto('/admin/feedback');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/07-feedback.png`, fullPage: true });
});
