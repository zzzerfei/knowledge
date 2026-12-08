import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  API_URL,
  approveIfPending,
  call,
  login,
  seedBOTChat,
  seedPhaseA,
  uiLogin,
  waitForSearch,
} from './phase-a-helpers';

test.describe.configure({ mode: 'serial' });

test.describe('阶段 A BOT：主链路', () => {
  test.beforeAll(async () => {
    await seedPhaseA();
  });

  test('BOT-10 上传 → 发布 → 搜索 → 引用 → 反馈 → 处理 → 用例 → 导出', async ({
    page,
    browser,
  }) => {
    const stamp = Date.now();
    const title = `BOT 主链路文档 ${stamp}`;
    const keyword = `BOT-UPLOAD-${stamp}`;
    const reason = `BOT 主链路：引用不完整 ${stamp}`;

    const userContext = await browser.newContext();
    const userPage = await userContext.newPage();

    try {
      // 1-3：员工登录 → 库列表入口 → 上传文档并选库
      await uiLogin(userPage, 'bot-a');
      await userPage.goto('/libraries');
      await expect(
        userPage.getByText('BOT 团队A库', { exact: true }).first(),
      ).toBeVisible();

      await userPage.goto('/documents');
      const uploadSelect = userPage.locator('.ant-select', {
        hasText: '上传到知识库（默认库）',
      });
      await uploadSelect.locator('input.ant-select-input').click();
      await userPage
        .locator('.ant-select-dropdown:visible .ant-select-item-option')
        .filter({ hasText: 'BOT 团队A库' })
        .click();

      await userPage.locator('input[type="file"]').setInputFiles({
        name: `${title}.md`,
        mimeType: 'text/markdown',
        buffer: Buffer.from(
          `# ${title}\n\n${keyword} 用于主链路验证。\n\n上线灰度由李明负责，窗口是周三。`,
        ),
      });
      await expect(userPage).toHaveURL(/\/documents\/\d+$/);
      const docId = userPage.url().match(/\/documents\/(\d+)/)?.[1];
      expect(docId).toBeTruthy();

      // 4：作者发布 → 审核员通过
      await userPage.getByRole('button', { name: /发\s*布/ }).click();
      await expect(userPage.getByText('待审核', { exact: true })).toBeVisible();

      const api = await playwrightRequest.newContext({ baseURL: API_URL });
      try {
        const reviewer = await login(api, 'reviewer');
        const admin = await login(api, 'admin');
        // 发布 → 审核任务入队有短暂延迟；轮询到已发布再等搜索索引
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await approveIfPending(api, reviewer, docId!);
          const document = await call(api, 'GET', `/documents/${docId}`, admin);
          if (document.status === 1) break;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        await waitForSearch(api, admin, keyword, title);
      } finally {
        await api.dispose();
      }

      // 5：员工搜索刚发布的文档
      await userPage.goto('/search');
      await userPage
        .getByPlaceholder('输入关键词，检索你有权限的文档')
        .fill(keyword);
      await userPage.getByRole('button', { name: /搜\s*索/ }).click();
      await expect(
        userPage.locator('.kh-hit', { hasText: title }).first(),
      ).toBeVisible();

      // 6：问答消息由 fixture 落库（不真实调用模型），引用走真实页面
      const chat = seedBOTChat(docId!, title);
      await userPage.goto(`/chat?session=${chat.sessionId}`);
      await expect(
        userPage.getByText('BOT 主链路回答：上线灰度由李明负责'),
      ).toBeVisible();
      await expect(userPage.locator('.kh-cite').first()).toBeVisible();

      const [docPage] = await Promise.all([
        userPage.waitForEvent('popup'),
        userPage.getByText('查看原文').first().click(),
      ]);
      await expect(docPage).toHaveURL(new RegExp(`/documents/${docId}`));
      await docPage.close();

      // 7：员工点踩并填写原因
      await userPage.getByRole('button', { name: '点踩' }).click();
      await userPage
        .getByPlaceholder('可选，例如：引用不完整、答非所问')
        .fill(reason);
      await userPage.getByRole('button', { name: /提\s*交/ }).click();
      await expect(userPage.locator('.kh-feedback-state')).toContainText(
        '已点踩',
      );

      // 8：管理员打开系统状态页，再处理反馈
      await uiLogin(page, 'admin');
      await page.goto('/admin/observability');
      await expect(
        page.getByRole('main').getByText('系统状态', { exact: true }),
      ).toBeVisible();

      await page.goto('/admin/feedback');
      const row = page.locator('tr', { hasText: reason });
      await expect(row).toBeVisible();
      await row.getByText('查看', { exact: true }).click();

      const drawer = page.getByRole('dialog', { name: '反馈详情' });
      await expect(drawer.getByText('BOT 主链路回答')).toBeVisible();

      // 反馈详情 → 观测页 trace
      await drawer.getByRole('button', { name: '在观测页打开' }).click();
      await expect(page).toHaveURL(/\/admin\/observability\?trace=/);
      await expect(
        page.getByRole('main').getByText('系统状态', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(new RegExp(`^trace ${chat.traceId.slice(0, 8)}`)),
      ).toBeVisible();

      await page.goto('/admin/feedback');
      const rowAgain = page.locator('tr', { hasText: reason });
      await expect(rowAgain).toBeVisible();
      await rowAgain.getByText('查看', { exact: true }).click();
      const drawerAgain = page.getByRole('dialog', { name: '反馈详情' });
      await drawerAgain.getByTestId('feedback-triage-status').click();
      await page
        .locator('.ant-select-dropdown:visible .ant-select-item-option')
        .filter({ hasText: '已处理' })
        .click();
      await drawerAgain
        .getByTestId('feedback-admin-note')
        .locator('textarea')
        .fill('BOT 主链路已完成');
      await drawerAgain.getByRole('button', { name: '保存处理' }).click();
      await expect(
        drawerAgain.getByText('已处理', { exact: true }).first(),
      ).toBeVisible();

      // 9：提升为评测用例
      await drawerAgain.getByTestId('feedback-gold-docs').click();
      await page
        .locator('.ant-select-dropdown:visible .ant-select-item-option')
        .filter({ hasText: title })
        .click();
      await drawerAgain
        .getByTestId('feedback-key-points')
        .locator('input')
        .fill('李明');
      await drawerAgain
        .getByRole('button', { name: '提升为评测用例' })
        .click();
      await expect(drawerAgain.getByText(/已提升：/)).toBeVisible();

      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: '评测用例' }).click();
      await expect(
        page
          .getByRole('tabpanel', { name: '评测用例' })
          .getByText('BOT 主链路：上线灰度谁负责？'),
      ).toBeVisible();

      // 10：导出到临时文件，验证反馈用例进入版本化数据
      const output = path.join(os.tmpdir(), `kh-bot10-eval-${stamp}.json`);
      execFileSync('pnpm', ['--dir', 'apps/api', 'eval:cases:export'], {
        cwd: process.cwd(),
        env: { ...process.env, EVAL_FEEDBACK_CASES_OUT: output },
        encoding: 'utf8',
        timeout: 120_000,
      });
      const payload = JSON.parse(readFileSync(output, 'utf8')) as {
        cases: Array<{ input: { question: string } }>;
      };
      expect(
        payload.cases.some((item) =>
          item.input.question.includes('BOT 主链路：上线灰度谁负责？'),
        ),
      ).toBe(true);
    } finally {
      await userContext.close();
    }
  });
});
